import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { SAFE_USER_SELECT, requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import {
  assignTeamMemberSchema,
  createPackageSchema,
  updatePackageStatusSchema,
  updateTeamMemberSchema,
} from '../validators/schemas.js';
import { buildZones, parseChainage } from '../services/chainageService.js';
import { writeAuditLog } from '../services/auditService.js';
import { ROLES } from '../services/stateMachineService.js';
import {
  assertPackageAccess,
  computePackageSummaryMetrics,
  getAccessiblePackageIds,
} from '../services/packageAccessService.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const accessibleIds = await getAccessiblePackageIds(req.user);
    const where = accessibleIds === null ? {} : { id: { in: accessibleIds } };

    const [packages, layers, activeSegments, rfiGroups] = await Promise.all([
      prisma.package.findMany({
        where,
        include: {
          chainageEquations: { orderBy: { sequenceOrder: 'asc' } },
          assignments: {
            where: { isActive: true },
            include: { user: { select: SAFE_USER_SELECT } },
          },
        },
        orderBy: { code: 'asc' },
      }),
      prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } }),
      prisma.rfiApprovedSegment.findMany({
        where: {
          status: 'ACTIVE',
          ...(accessibleIds === null ? {} : { packageId: { in: accessibleIds } }),
        },
        select: { packageId: true, layerId: true, physStartM: true, physEndM: true },
      }),
      prisma.rfi.groupBy({
        by: ['packageId'],
        where: accessibleIds === null ? {} : { packageId: { in: accessibleIds } },
        _count: { _all: true },
      }),
    ]);

    const rfiCountByPkg = new Map(rfiGroups.map((g) => [g.packageId, g._count._all]));

    const enriched = packages.map((pkg) => {
      const pkgSegs = activeSegments.filter((s) => s.packageId === pkg.id);
      const rfiCount = rfiCountByPkg.get(pkg.id) || 0;
      const metrics = computePackageSummaryMetrics(pkg, layers, pkgSegs, rfiCount);

      const activePMs = pkg.assignments
        .filter((a) => a.role === ROLES.PROJECT_MANAGER)
        .map((a) => a.user);
      const activeContractors = pkg.assignments
        .filter((a) => a.role === ROLES.CONTRACTOR)
        .map((a) => a.user);
      const activeEngineers = pkg.assignments
        .filter((a) => a.role === ROLES.ENGINEER)
        .map((a) => a.user);

      return {
        ...pkg,
        status: metrics.status,
        statusLabel: metrics.statusLabel,
        overallPercent: metrics.overallPercent,
        assignedPm: activePMs[0] || null,
        teamCounts: {
          projectManagers: activePMs.length,
          contractors: activeContractors.length,
          engineers: activeEngineers.length,
        },
      };
    });

    res.json({ packages: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const pkgId = req.params.id;
    await assertPackageAccess(req.user, pkgId);

    const [pkg, layers, activeSegments, rfiCount, auditLogs] = await Promise.all([
      prisma.package.findUnique({
        where: { id: pkgId },
        include: {
          chainageEquations: { orderBy: { sequenceOrder: 'asc' } },
          assignments: {
            include: {
              user: { select: SAFE_USER_SELECT },
              assignedBy: { select: { id: true, name: true, email: true, role: true } },
            },
            orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
          },
        },
      }),
      prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } }),
      prisma.rfiApprovedSegment.findMany({
        where: { packageId: pkgId, status: 'ACTIVE' },
        select: { layerId: true, physStartM: true, physEndM: true },
      }),
      prisma.rfi.count({ where: { packageId: pkgId } }),
      prisma.auditLog.findMany({
        where: {
          OR: [{ packageId: pkgId }, { entityType: 'PACKAGE', entityId: pkgId }],
        },
        include: {
          actor: { select: { id: true, name: true, email: true, role: true } },
          rfi: { select: { id: true, rfiNumber: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    if (!pkg) throw new NotFoundError('Package not found');

    const metrics = computePackageSummaryMetrics(pkg, layers, activeSegments, rfiCount);

    const activeAssignments = pkg.assignments.filter((a) => a.isActive);
    const projectManagers = activeAssignments
      .filter((a) => a.role === ROLES.PROJECT_MANAGER)
      .map((a) => a.user);
    const contractors = activeAssignments
      .filter((a) => a.role === ROLES.CONTRACTOR)
      .map((a) => a.user);
    const engineers = activeAssignments
      .filter((a) => a.role === ROLES.ENGINEER)
      .map((a) => a.user);

    res.json({
      package: {
        ...pkg,
        status: metrics.status,
        statusLabel: metrics.statusLabel,
        overallPercent: metrics.overallPercent,
        layerProgress: metrics.layerProgress,
        assignedPm: projectManagers[0] || null,
        projectManagers,
        contractors,
        engineers,
        auditLogs,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(createPackageSchema),
  async (req, res, next) => {
    try {
      const startChainageM = parseChainage(req.body.startChainage);
      const endChainageM = parseChainage(req.body.endChainage);
      const eqInputs = (req.body.chainageEquations || []).map((eq, idx) => ({
        sequenceOrder: idx + 1,
        backChainageM: parseChainage(eq.backChainage),
        aheadChainageM: parseChainage(eq.aheadChainage),
        description: eq.description || null,
      }));

      const { totalPhysicalLengthM } = buildZones(
        { startChainageM, endChainageM },
        eqInputs
      );

      const pmEmail = req.body.pmEmail.toLowerCase().trim();

      const created = await prisma.$transaction(async (tx) => {
        const pmUser = await tx.user.findUnique({ where: { email: pmEmail } });
        if (!pmUser) {
          throw new ValidationError(`No registered user found with email ${pmEmail}`);
        }
        if (pmUser.role !== ROLES.PROJECT_MANAGER) {
          throw new ValidationError(
            `User ${pmEmail} has role ${pmUser.role}. Only a PROJECT_MANAGER can be assigned as package PM.`
          );
        }
        if (pmUser.approvalStatus !== 'APPROVED' || !pmUser.isActive) {
          throw new ValidationError(`Project Manager ${pmEmail} is not active`);
        }

        const pkg = await tx.package.create({
          data: {
            code: req.body.code.toUpperCase(),
            name: req.body.name,
            startChainageM,
            endChainageM,
            totalPhysicalLengthM,
            chainageEquations: {
              create: eqInputs,
            },
            assignments: {
              create: {
                userId: pmUser.id,
                role: ROLES.PROJECT_MANAGER,
                isActive: true,
                assignedById: req.user.id,
              },
            },
          },
          include: {
            chainageEquations: { orderBy: { sequenceOrder: 'asc' } },
            assignments: {
              include: { user: { select: SAFE_USER_SELECT } },
            },
          },
        });

        await writeAuditLog(tx, {
          entityType: 'PACKAGE',
          entityId: pkg.id,
          packageId: pkg.id,
          action: 'PACKAGE_CREATED',
          field: 'code',
          newValue: pkg.code,
          reason: `Created package ${pkg.code} with PM ${pmUser.email}`,
          actor: req.user,
        });

        await writeAuditLog(tx, {
          entityType: 'PACKAGE_ASSIGNMENT',
          entityId: pmUser.id,
          packageId: pkg.id,
          action: 'PACKAGE_PM_ASSIGNED',
          field: 'projectManager',
          oldValue: null,
          newValue: `${pmUser.email} (${pmUser.role})`,
          reason: `Assigned PM ${pmUser.email} to ${pkg.code} on package creation`,
          actor: req.user,
        });

        return pkg;
      });

      res.status(201).json({ package: created });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id/status',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(updatePackageStatusSchema),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.package.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new NotFoundError('Package not found');

        const pkg = await tx.package.update({
          where: { id: existing.id },
          data: { isOnHold: req.body.isOnHold },
        });

        await writeAuditLog(tx, {
          entityType: 'PACKAGE',
          entityId: pkg.id,
          packageId: pkg.id,
          action: req.body.isOnHold ? 'PACKAGE_PUT_ON_HOLD' : 'PACKAGE_RESUMED',
          field: 'isOnHold',
          oldValue: String(existing.isOnHold),
          newValue: String(pkg.isOnHold),
          reason: req.body.reason || null,
          actor: req.user,
        });

        return pkg;
      });

      res.json({ package: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  '/:id/equations',
  requireAuth,
  requireRole(ROLES.ADMIN),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const equations = Array.isArray(req.body.chainageEquations)
        ? req.body.chainageEquations
        : [];

      const updated = await prisma.$transaction(async (tx) => {
        const pkg = await tx.package.findUnique({ where: { id } });
        if (!pkg) throw new NotFoundError('Package not found');

        const eqInputs = equations.map((eq, idx) => ({
          sequenceOrder: idx + 1,
          backChainageM: parseChainage(eq.backChainage),
          aheadChainageM: parseChainage(eq.aheadChainage),
          description: eq.description || null,
        }));

        const { totalPhysicalLengthM } = buildZones(pkg, eqInputs);

        await tx.chainageEquation.deleteMany({ where: { packageId: id } });
        const result = await tx.package.update({
          where: { id },
          data: {
            totalPhysicalLengthM,
            chainageEquations: { create: eqInputs },
          },
          include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
        });

        await writeAuditLog(tx, {
          entityType: 'PACKAGE',
          entityId: id,
          packageId: id,
          action: 'CHAINAGE_EQUATIONS_UPDATED',
          field: 'chainageEquations',
          newValue: eqInputs,
          actor: req.user,
        });

        return result;
      });

      res.json({ package: updated });
    } catch (err) {
      next(err);
    }
  }
);

// Team Management: View Package Team
router.get('/:id/team', requireAuth, async (req, res, next) => {
  try {
    const pkgId = req.params.id;
    await assertPackageAccess(req.user, pkgId);

    const assignments = await prisma.packageAssignment.findMany({
      where: { packageId: pkgId },
      include: {
        user: { select: SAFE_USER_SELECT },
        assignedBy: { select: { id: true, name: true, email: true, role: true } },
      },
      orderBy: [{ isActive: 'desc' }, { role: 'asc' }, { createdAt: 'asc' }],
    });

    res.json({ assignments });
  } catch (err) {
    next(err);
  }
});

// Team Management: Assign Contractor or Engineer (or PM by Admin) via registered email
router.post(
  '/:id/team',
  requireAuth,
  requireRole(ROLES.ADMIN, ROLES.PROJECT_MANAGER),
  validateBody(assignTeamMemberSchema),
  async (req, res, next) => {
    try {
      const pkgId = req.params.id;
      await assertPackageAccess(req.user, pkgId);

      const targetEmail = req.body.email.toLowerCase().trim();
      const isAdminActor = req.user.role === ROLES.ADMIN;

      const assignment = await prisma.$transaction(async (tx) => {
        const pkg = await tx.package.findUnique({ where: { id: pkgId } });
        if (!pkg) throw new NotFoundError('Package not found');

        const targetUser = await tx.user.findUnique({ where: { email: targetEmail } });
        if (!targetUser) {
          throw new ValidationError(`No registered user found with email ${targetEmail}`);
        }
        if (targetUser.approvalStatus !== 'APPROVED' || !targetUser.isActive) {
          throw new ValidationError(
            `User ${targetEmail} cannot be assigned (status: ${targetUser.approvalStatus}, active: ${targetUser.isActive})`
          );
        }

        if (targetUser.role === ROLES.ADMIN) {
          throw new ForbiddenError('Admin accounts have global access and cannot be added as package team members');
        }

        if (!isAdminActor && targetUser.role === ROLES.PROJECT_MANAGER) {
          throw new ForbiddenError('Project Managers cannot assign or modify other Project Manager accounts');
        }

        const existing = await tx.packageAssignment.findUnique({
          where: {
            packageId_userId: {
              packageId: pkgId,
              userId: targetUser.id,
            },
          },
        });

        if (existing && existing.isActive) {
          throw new ConflictError(`${targetEmail} is already assigned to package ${pkg.code}`);
        }

        let result;
        if (existing) {
          result = await tx.packageAssignment.update({
            where: { id: existing.id },
            data: {
              isActive: true,
              role: targetUser.role,
              assignedById: req.user.id,
            },
            include: {
              user: { select: SAFE_USER_SELECT },
              assignedBy: { select: { id: true, name: true, email: true, role: true } },
            },
          });
        } else {
          result = await tx.packageAssignment.create({
            data: {
              packageId: pkgId,
              userId: targetUser.id,
              role: targetUser.role,
              isActive: true,
              assignedById: req.user.id,
            },
            include: {
              user: { select: SAFE_USER_SELECT },
              assignedBy: { select: { id: true, name: true, email: true, role: true } },
            },
          });
        }

        await writeAuditLog(tx, {
          entityType: 'PACKAGE_ASSIGNMENT',
          entityId: result.id,
          packageId: pkgId,
          action: isAdminActor
            ? targetUser.role === ROLES.PROJECT_MANAGER
              ? 'PACKAGE_PM_ASSIGNED'
              : 'ADMIN_OVERRIDE_ASSIGNED'
            : 'PACKAGE_MEMBER_ASSIGNED',
          field: 'packageAssignment',
          oldValue: existing ? `${targetUser.email} (inactive)` : null,
          newValue: `${targetUser.email} (${targetUser.role})`,
          reason:
            req.body.reason ||
            `${req.user.role} assigned ${targetUser.email} (${targetUser.role}) to ${pkg.code}`,
          actor: req.user,
        });

        return result;
      });

      res.status(201).json({ assignment });
    } catch (err) {
      next(err);
    }
  }
);

async function handleTeamAccessToggle(req, res, next, targetActive) {
  try {
    const { id: pkgId, userId } = req.params;
    await assertPackageAccess(req.user, pkgId);

    const isAdminActor = req.user.role === ROLES.ADMIN;

    const updated = await prisma.$transaction(async (tx) => {
      const pkg = await tx.package.findUnique({ where: { id: pkgId } });
      if (!pkg) throw new NotFoundError('Package not found');

      const existing = await tx.packageAssignment.findUnique({
        where: {
          packageId_userId: {
            packageId: pkgId,
            userId,
          },
        },
        include: { user: { select: SAFE_USER_SELECT } },
      });

      if (!existing) {
        throw new NotFoundError('Package team assignment not found');
      }

      if (!isAdminActor && (existing.role === ROLES.PROJECT_MANAGER || existing.role === ROLES.ADMIN)) {
        throw new ForbiddenError('Project Managers cannot modify or revoke another Project Manager\'s access');
      }

      const result = await tx.packageAssignment.update({
        where: { id: existing.id },
        data: {
          isActive: targetActive,
          assignedById: req.user.id,
        },
        include: {
          user: { select: SAFE_USER_SELECT },
          assignedBy: { select: { id: true, name: true, email: true, role: true } },
        },
      });

      const action = targetActive
        ? isAdminActor
          ? 'ADMIN_OVERRIDE_REACTIVATED'
          : 'PACKAGE_MEMBER_REACTIVATED'
        : isAdminActor
        ? 'ADMIN_OVERRIDE_REVOKED'
        : 'PACKAGE_MEMBER_REMOVED';

      await writeAuditLog(tx, {
        entityType: 'PACKAGE_ASSIGNMENT',
        entityId: result.id,
        packageId: pkgId,
        action,
        field: 'isActive',
        oldValue: `${existing.user.email}: ${existing.isActive}`,
        newValue: `${existing.user.email}: ${targetActive}`,
        reason:
          req.body?.reason ||
          `${req.user.role} ${targetActive ? 'reactivated' : 'revoked'} ${existing.user.email} on ${pkg.code}`,
        actor: req.user,
      });

      return result;
    });

    res.json({ assignment: updated });
  } catch (err) {
    next(err);
  }
}

router.patch(
  '/:id/team/:userId',
  requireAuth,
  requireRole(ROLES.ADMIN, ROLES.PROJECT_MANAGER),
  validateBody(updateTeamMemberSchema),
  (req, res, next) => handleTeamAccessToggle(req, res, next, req.body.isActive)
);

router.delete(
  '/:id/team/:userId',
  requireAuth,
  requireRole(ROLES.ADMIN, ROLES.PROJECT_MANAGER),
  (req, res, next) => handleTeamAccessToggle(req, res, next, false)
);

export default router;
