import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma.js';
import { SAFE_USER_SELECT, requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import {
  createUserSchema,
  rejectRegistrationSchema,
  updateUserSchema,
} from '../validators/schemas.js';
import { ROLES } from '../services/stateMachineService.js';
import { writeAuditLog } from '../services/auditService.js';
import { BadRequestError, NotFoundError } from '../lib/errors.js';

const router = Router();

router.get('/', requireAuth, requireRole(ROLES.ADMIN), async (req, res, next) => {
  try {
    const where = {};
    if (req.query.approvalStatus) {
      where.approvalStatus = String(req.query.approvalStatus);
    }
    const users = await prisma.user.findMany({
      where,
      select: SAFE_USER_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(createUserSchema),
  async (req, res, next) => {
    try {
      const initialPassword = req.body.password || 'Password@123';
      const passwordHash = await bcrypt.hash(initialPassword, 10);

      const user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: req.body.email.toLowerCase().trim(),
            name: req.body.name.trim(),
            role: req.body.role,
            approvalStatus: 'APPROVED',
            isActive: true,
            approvedAt: new Date(),
            approvedById: req.user.id,
            passwordHash,
          },
          select: SAFE_USER_SELECT,
        });
        await writeAuditLog(tx, {
          entityType: 'USER',
          entityId: created.id,
          action: 'USER_CREATED',
          field: 'role',
          newValue: created.role,
          reason: `Admin created ${created.email}`,
          actor: req.user,
        });
        return created;
      });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/approve',
  requireAuth,
  requireRole(ROLES.ADMIN),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new NotFoundError('User not found');
        if (existing.approvalStatus === 'APPROVED' && existing.isActive) {
          throw new BadRequestError('User registration is already approved');
        }

        const user = await tx.user.update({
          where: { id: existing.id },
          data: {
            approvalStatus: 'APPROVED',
            isActive: true,
            approvedAt: new Date(),
            approvedById: req.user.id,
            rejectionReason: null,
          },
          select: SAFE_USER_SELECT,
        });

        await writeAuditLog(tx, {
          entityType: 'USER',
          entityId: user.id,
          action: 'USER_REGISTRATION_APPROVED',
          field: 'approvalStatus',
          oldValue: existing.approvalStatus,
          newValue: 'APPROVED',
          reason: `Approved contractor account ${user.email}`,
          actor: req.user,
        });

        return user;
      });

      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/reject',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(rejectRegistrationSchema),
  async (req, res, next) => {
    try {
      const reason = req.body.reason?.trim() || 'Registration rejected by Administrator';
      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new NotFoundError('User not found');

        const user = await tx.user.update({
          where: { id: existing.id },
          data: {
            approvalStatus: 'REJECTED',
            isActive: false,
            rejectionReason: reason,
          },
          select: SAFE_USER_SELECT,
        });

        await writeAuditLog(tx, {
          entityType: 'USER',
          entityId: user.id,
          action: 'USER_REGISTRATION_REJECTED',
          field: 'approvalStatus',
          oldValue: existing.approvalStatus,
          newValue: 'REJECTED',
          reason,
          actor: req.user,
        });

        return user;
      });

      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(updateUserSchema),
  async (req, res, next) => {
    try {
      const { password, ...rest } = req.body;
      const updateData = { ...rest };
      if (password) {
        updateData.passwordHash = await bcrypt.hash(password, 10);
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: req.params.id } });
        if (!existing) throw new NotFoundError('User not found');

        const user = await tx.user.update({
          where: { id: req.params.id },
          data: updateData,
          select: SAFE_USER_SELECT,
        });

        if (req.body.role && req.body.role !== existing.role) {
          await writeAuditLog(tx, {
            entityType: 'USER',
            entityId: user.id,
            action: 'USER_ROLE_CHANGED',
            field: 'role',
            oldValue: existing.role,
            newValue: user.role,
            actor: req.user,
          });
        }
        if (req.body.isActive !== undefined && req.body.isActive !== existing.isActive) {
          await writeAuditLog(tx, {
            entityType: 'USER',
            entityId: user.id,
            action: req.body.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
            field: 'isActive',
            oldValue: String(existing.isActive),
            newValue: String(user.isActive),
            actor: req.user,
          });
        }
        return user;
      });
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
