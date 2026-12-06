import { prisma } from '../lib/prisma.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';
import {
  assertCuringTimeElapsed,
  assertLowerLayerCoverage,
  assertMinimumLength,
  assertNoSameLayerOverlap,
  buildZones,
  computePartialApprovalSplit,
  formatPhysicalRange,
  intervalsOverlap,
  physicalToStation,
  resolveRangeToPhysical,
} from './chainageService.js';
import {
  OPEN_RFI_STATUSES,
  RFI_STATUS,
  ROLES,
  assertTransitionAllowed,
} from './stateMachineService.js';
import { writeAuditLog } from './auditService.js';

function formatRfiSequence(packageCode, layerCode, seq) {
  return `${packageCode}/${layerCode}/${String(seq).padStart(4, '0')}`;
}

async function lockRfiForUpdate(tx, rfiId, expectedVersion) {
  const rows = await tx.$queryRaw`
    SELECT id, status, version
    FROM "Rfi"
    WHERE id = ${rfiId}
    FOR UPDATE
  `;

  if (!rows || rows.length === 0) {
    throw new NotFoundError('RFI not found');
  }

  const locked = rows[0];
  if (expectedVersion !== undefined && expectedVersion !== null && locked.version !== expectedVersion) {
    throw new ConflictError(
      `Conflict: This RFI was already updated (current status: ${locked.status}, version: ${locked.version}). Refresh and try again.`,
      {
        currentStatus: locked.status,
        currentVersion: locked.version,
        expectedVersion,
      }
    );
  }

  return locked;
}

async function validateRfiPlacement(tx, {
  pkg,
  equations,
  layer,
  targetRange,
  excludeRfiId = null,
  isRevision = false,
  now = new Date(),
}) {
  // Serialize concurrent RFI creations/submissions on the same package + layer
  const lockKey = `${pkg.id}:${layer.id}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

  const { zones } = buildZones(pkg, equations);

  const [sameLayerOpenRfis, sameLayerApprovedSegments] = await Promise.all([
    tx.rfi.findMany({
      where: {
        packageId: pkg.id,
        layerId: layer.id,
        status: { in: OPEN_RFI_STATUSES },
      },
      select: { id: true, rfiNumber: true, status: true, physStartM: true, physEndM: true },
    }),
    tx.rfiApprovedSegment.findMany({
      where: {
        packageId: pkg.id,
        layerId: layer.id,
        status: 'ACTIVE',
      },
      select: { id: true, physStartM: true, physEndM: true, approvedAt: true },
    }),
  ]);


  async function validateRfiPlacement(tx, {
    pkg,
    equations,
    layer,
    targetRange,
    excludeRfiId = null,
    isRevision = false,
    now = new Date(),
  }) {
    // Serialize concurrent RFI creations/submissions
    // on the same package + layer.
    const lockKey = `${pkg.id}:${layer.id}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

    const { zones } = buildZones(pkg, equations);

    // 1. Check lower-layer approval first.
    const lowerLayer = await tx.layer.findFirst({
      where: { sequenceOrder: { lt: layer.sequenceOrder } },
      orderBy: { sequenceOrder: 'desc' },
    });

    if (lowerLayer) {
      const lowerApprovedSegments = await tx.rfiApprovedSegment.findMany({
        where: {
          packageId: pkg.id,
          layerId: lowerLayer.id,
          status: 'ACTIVE',
        },
        select: {
          id: true,
          physStartM: true,
          physEndM: true,
          approvedAt: true,
        },
      });

      assertLowerLayerCoverage({
        targetRange,
        lowerLayer,
        lowerApprovedSegments,
        zones,
      });

      assertCuringTimeElapsed({
        targetRange,
        lowerLayer,
        lowerApprovedSegments,
        zones,
        now,
      });
    }

    // 2. Check same-layer overlaps.
    const [sameLayerOpenRfis, sameLayerApprovedSegments] = await Promise.all([
      tx.rfi.findMany({
        where: {
          packageId: pkg.id,
          layerId: layer.id,
          status: { in: OPEN_RFI_STATUSES },
        },
        select: {
          id: true,
          rfiNumber: true,
          status: true,
          physStartM: true,
          physEndM: true,
        },
      }),
      tx.rfiApprovedSegment.findMany({
        where: {
          packageId: pkg.id,
          layerId: layer.id,
          status: 'ACTIVE',
        },
        select: {
          id: true,
          physStartM: true,
          physEndM: true,
          approvedAt: true,
        },
      }),
    ]);

    assertNoSameLayerOverlap({
      targetRange,
      sameLayerOpenRfis,
      sameLayerApprovedSegments,
      zones,
      excludeRfiId,
    });

    // 3. Check minimum length.
    assertMinimumLength({
      targetRange,
      sameLayerApprovedSegments,
      minLengthM: layer.minLengthM,
      isRevision,
    });

    return { zones };
  }


  const lowerLayer = await tx.layer.findFirst({
    where: { sequenceOrder: { lt: layer.sequenceOrder } },
    orderBy: { sequenceOrder: 'desc' },
  });

  if (lowerLayer) {
    const lowerApprovedSegments = await tx.rfiApprovedSegment.findMany({
      where: {
        packageId: pkg.id,
        layerId: lowerLayer.id,
        status: 'ACTIVE',
      },
      select: { id: true, physStartM: true, physEndM: true, approvedAt: true },
    });

    assertLowerLayerCoverage({
      targetRange,
      lowerLayer,
      lowerApprovedSegments,
      zones,
    });

    assertCuringTimeElapsed({
      targetRange,
      lowerLayer,
      lowerApprovedSegments,
      zones,
      now,
    });
  }

  return { zones };
}

export async function listRfis(filters = {}) {
  const where = {};
  if (filters.packageId) {
    where.packageId = filters.packageId;
  } else if (Array.isArray(filters.allowedPackageIds)) {
    where.packageId = { in: filters.allowedPackageIds };
  }
  if (filters.layerId) where.layerId = filters.layerId;
  if (filters.status) where.status = filters.status;
  if (filters.atRisk !== undefined) where.atRisk = filters.atRisk === true || filters.atRisk === 'true';
  if (filters.search) {
    where.OR = [
      { rfiNumber: { contains: filters.search, mode: 'insensitive' } },
      { workDescription: { contains: filters.search, mode: 'insensitive' } },
    ];
  }
  if (filters.physStartM !== undefined && filters.physEndM !== undefined) {
    where.physStartM = { lt: Number(filters.physEndM) };
    where.physEndM = { gt: Number(filters.physStartM) };
  }

  return prisma.rfi.findMany({
    where,
    include: {
      package: { select: { id: true, code: true, name: true } },
      layer: { select: { id: true, code: true, name: true, sequenceOrder: true, colorHex: true } },
      createdBy: { select: { id: true, name: true, email: true, role: true } },
      scheduledBy: { select: { id: true, name: true } },
      inspectedBy: { select: { id: true, name: true } },
      decidedBy: { select: { id: true, name: true } },
      approvedSegments: {
        orderBy: { physStartM: 'asc' },
      },
    },
    orderBy: [{ createdAt: 'desc' }],
  });
}

export async function getRfiById(id) {
  const rfi = await prisma.rfi.findUnique({
    where: { id },
    include: {
      package: {
        include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
      },
      layer: true,
      createdBy: { select: { id: true, name: true, email: true, role: true } },
      scheduledBy: { select: { id: true, name: true, email: true, role: true } },
      inspectedBy: { select: { id: true, name: true, email: true, role: true } },
      decidedBy: { select: { id: true, name: true, email: true, role: true } },
      parentRfi: { select: { id: true, rfiNumber: true, status: true } },
      revisions: {
        select: {
          id: true,
          rfiNumber: true,
          revision: true,
          status: true,
          physStartM: true,
          physEndM: true,
          startChainageM: true,
          endChainageM: true,
          createdAt: true,
        },
        orderBy: { revision: 'asc' },
      },
      approvedSegments: {
        include: {
          approvedBy: { select: { id: true, name: true } },
          revokedBy: { select: { id: true, name: true } },
        },
        orderBy: { physStartM: 'asc' },
      },
      auditLogs: {
        include: {
          actor: { select: { id: true, name: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });

  if (!rfi) {
    throw new NotFoundError('RFI not found');
  }
  return rfi;
}

export async function createRfi(actor, payload) {
  if (actor.role !== ROLES.CONTRACTOR) {
    throw new ForbiddenError('Only Contractors can raise RFIs');
  }

  const now = new Date();
  const submitNow = Boolean(payload.submitNow);

  return prisma.$transaction(
    async (tx) => {
      const pkg = await tx.package.findUnique({
        where: { id: payload.packageId },
        include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
      });
      if (!pkg) throw new NotFoundError('Package not found');

      const layer = await tx.layer.findUnique({ where: { id: payload.layerId } });
      if (!layer) throw new NotFoundError('Layer not found');

      const resolved = resolveRangeToPhysical(
        {
          startChainage: payload.startChainage,
          endChainage: payload.endChainage,
          startZone: payload.startZone,
          endZone: payload.endZone,
        },
        pkg,
        pkg.chainageEquations
      );

      await validateRfiPlacement(tx, {
        pkg,
        equations: pkg.chainageEquations,
        layer,
        targetRange: { start: resolved.physStartM, end: resolved.physEndM },
        now,
      });

      const updatedPkg = await tx.package.update({
        where: { id: pkg.id },
        data: { nextRfiSeq: { increment: 1 } },
        select: { nextRfiSeq: true },
      });
      const seq = updatedPkg.nextRfiSeq - 1;
      const baseNumber = formatRfiSequence(pkg.code, layer.code, seq);

      const created = await tx.rfi.create({
        data: {
          rfiNumber: baseNumber,
          baseNumber,
          revision: 0,
          packageId: pkg.id,
          layerId: layer.id,
          startChainageM: resolved.startChainageM,
          endChainageM: resolved.endChainageM,
          startZone: resolved.startZone,
          endZone: resolved.endZone,
          physStartM: resolved.physStartM,
          physEndM: resolved.physEndM,
          status: submitNow ? RFI_STATUS.SUBMITTED : RFI_STATUS.DRAFT,
          workDescription: payload.workDescription || null,
          createdById: actor.id,
          submittedAt: submitNow ? now : null,
        },
        include: {
          package: { select: { id: true, code: true, name: true } },
          layer: { select: { id: true, code: true, name: true, sequenceOrder: true } },
        },
      });

      await writeAuditLog(tx, {
        entityType: 'RFI',
        entityId: created.id,
        packageId: created.packageId,
        rfiId: created.id,
        action: submitNow ? 'RFI_CREATED_AND_SUBMITTED' : 'RFI_DRAFT_CREATED',
        field: 'status',
        oldValue: null,
        newValue: created.status,
        actor,
      });

      return created;
    },

    {
      maxWait: 10000,
      timeout: 15000,
    }
  );

}

export async function updateDraftRfi(actor, rfiId, payload) {
  if (actor.role !== ROLES.CONTRACTOR) {
    throw new ForbiddenError('Only Contractors can edit Draft RFIs');
  }

  return prisma.$transaction(
    async (tx) => {
      await lockRfiForUpdate(tx, rfiId, payload.version);

      const existing = await tx.rfi.findUnique({
        where: { id: rfiId },
        include: {
          package: { include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } } },
          layer: true,
        },
      });
      if (!existing) throw new NotFoundError('RFI not found');
      if (existing.status !== RFI_STATUS.DRAFT) {
        throw new BadRequestError(`Cannot edit RFI in ${existing.status} status. Only DRAFT RFIs can be edited.`);
      }

      let nextStartM = existing.startChainageM;
      let nextEndM = existing.endChainageM;
      let nextStartZone = existing.startZone;
      let nextEndZone = existing.endZone;
      let nextPhysStartM = existing.physStartM;
      let nextPhysEndM = existing.physEndM;

      if (payload.startChainage !== undefined || payload.endChainage !== undefined) {
        const resolved = resolveRangeToPhysical(
          {
            startChainage: payload.startChainage ?? existing.startChainageM,
            endChainage: payload.endChainage ?? existing.endChainageM,
            startZone: payload.startZone ?? existing.startZone,
            endZone: payload.endZone ?? existing.endZone,
          },
          existing.package,
          existing.package.chainageEquations
        );
        nextStartM = resolved.startChainageM;
        nextEndM = resolved.endChainageM;
        nextStartZone = resolved.startZone;
        nextEndZone = resolved.endZone;
        nextPhysStartM = resolved.physStartM;
        nextPhysEndM = resolved.physEndM;
      }

      await validateRfiPlacement(tx, {
        pkg: existing.package,
        equations: existing.package.chainageEquations,
        layer: existing.layer,
        targetRange: { start: nextPhysStartM, end: nextPhysEndM },
        excludeRfiId: existing.id,
        isRevision: existing.revision > 0,
      });

      const updated = await tx.rfi.update({
        where: { id: existing.id },
        data: {
          startChainageM: nextStartM,
          endChainageM: nextEndM,
          startZone: nextStartZone,
          endZone: nextEndZone,
          physStartM: nextPhysStartM,
          physEndM: nextPhysEndM,
          workDescription:
            payload.workDescription !== undefined ? payload.workDescription : existing.workDescription,
          version: { increment: 1 },
        },
      });

      if (nextPhysStartM !== existing.physStartM || nextPhysEndM !== existing.physEndM) {
        await writeAuditLog(tx, {
          entityType: 'RFI',
          entityId: existing.id,
          packageId: existing.packageId,
          rfiId: existing.id,
          action: 'RFI_CHAINAGE_UPDATED',
          field: 'chainageRange',
          oldValue: `${existing.physStartM}-${existing.physEndM}`,
          newValue: `${nextPhysStartM}-${nextPhysEndM}`,
          actor,
        });
      }
      if (
        payload.workDescription !== undefined &&
        payload.workDescription !== existing.workDescription
      ) {
        await writeAuditLog(tx, {
          entityType: 'RFI',
          entityId: existing.id,
          packageId: existing.packageId,
          rfiId: existing.id,
          action: 'RFI_DESCRIPTION_UPDATED',
          field: 'workDescription',
          oldValue: existing.workDescription,
          newValue: payload.workDescription,
          actor,
        });
      }

      return updated;
    });
}

export async function submitRfi(actor, rfiId, payload = {}) {
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const locked = await lockRfiForUpdate(tx, rfiId, payload.version);
    assertTransitionAllowed(locked.status, RFI_STATUS.SUBMITTED, actor.role);

    const existing = await tx.rfi.findUnique({
      where: { id: rfiId },
      include: {
        package: { include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } } },
        layer: true,
      },
    });

    await validateRfiPlacement(tx, {
      pkg: existing.package,
      equations: existing.package.chainageEquations,
      layer: existing.layer,
      targetRange: { start: existing.physStartM, end: existing.physEndM },
      excludeRfiId: existing.id,
      isRevision: existing.revision > 0,
      now,
    });

    const updated = await tx.rfi.update({
      where: { id: existing.id },
      data: {
        status: RFI_STATUS.SUBMITTED,
        submittedAt: now,
        version: { increment: 1 },
      },
    });

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: existing.id,
      packageId: existing.packageId,
      rfiId: existing.id,
      action: 'RFI_SUBMITTED',
      field: 'status',
      oldValue: existing.status,
      newValue: RFI_STATUS.SUBMITTED,
      actor,
    });

    return updated;
  });
}

export async function reviseRejectedRfi(actor, rfiId, payload = {}) {
  if (actor.role !== ROLES.CONTRACTOR) {
    throw new ForbiddenError('Only Contractors can resubmit rejected RFIs as revisions');
  }

  const now = new Date();
  const submitNow = Boolean(payload.submitNow);

  return prisma.$transaction(async (tx) => {
    const parent = await tx.rfi.findUnique({
      where: { id: rfiId },
      include: {
        package: { include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } } },
        layer: true,
      },
    });
    if (!parent) throw new NotFoundError('RFI not found');
    if (parent.status !== RFI_STATUS.REJECTED) {
      throw new BadRequestError(`Only REJECTED RFIs can be revised. Current status: ${parent.status}`);
    }

    const startChainage = payload.startChainage ?? parent.startChainageM;
    const endChainage = payload.endChainage ?? parent.endChainageM;
    const startZone = payload.startZone ?? parent.startZone;
    const endZone = payload.endZone ?? parent.endZone;

    const resolved = resolveRangeToPhysical(
      { startChainage, endChainage, startZone, endZone },
      parent.package,
      parent.package.chainageEquations
    );

    const sameRangeAsParent =
      resolved.physStartM === parent.physStartM && resolved.physEndM === parent.physEndM;

    await validateRfiPlacement(tx, {
      pkg: parent.package,
      equations: parent.package.chainageEquations,
      layer: parent.layer,
      targetRange: { start: resolved.physStartM, end: resolved.physEndM },
      isRevision: sameRangeAsParent || parent.revision > 0,
      now,
    });

    const maxRevAgg = await tx.rfi.aggregate({
      where: { baseNumber: parent.baseNumber },
      _max: { revision: true },
    });
    const nextRev = (maxRevAgg._max.revision ?? 0) + 1;
    const rfiNumber = `${parent.baseNumber}/R${nextRev}`;

    const revisionRfi = await tx.rfi.create({
      data: {
        rfiNumber,
        baseNumber: parent.baseNumber,
        revision: nextRev,
        parentRfiId: parent.id,
        packageId: parent.packageId,
        layerId: parent.layerId,
        startChainageM: resolved.startChainageM,
        endChainageM: resolved.endChainageM,
        startZone: resolved.startZone,
        endZone: resolved.endZone,
        physStartM: resolved.physStartM,
        physEndM: resolved.physEndM,
        status: submitNow ? RFI_STATUS.SUBMITTED : RFI_STATUS.DRAFT,
        workDescription: payload.workDescription ?? parent.workDescription,
        createdById: actor.id,
        submittedAt: submitNow ? now : null,
      },
    });

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: revisionRfi.id,
      packageId: revisionRfi.packageId,
      rfiId: revisionRfi.id,
      action: 'RFI_REVISION_CREATED',
      field: 'rfiNumber',
      oldValue: parent.rfiNumber,
      newValue: revisionRfi.rfiNumber,
      reason: payload.correctiveActionNotes || 'Contractor revision for rejected RFI',
      actor,
    });

    return revisionRfi;
  });
}

export async function scheduleRfi(actor, rfiId, payload) {
  const now = new Date();
  const scheduledFor = payload.scheduledFor ? new Date(payload.scheduledFor) : now;

  return prisma.$transaction(async (tx) => {
    const locked = await lockRfiForUpdate(tx, rfiId, payload.version);
    assertTransitionAllowed(locked.status, RFI_STATUS.SCHEDULED, actor.role);

    const updated = await tx.rfi.update({
      where: { id: rfiId },
      data: {
        status: RFI_STATUS.SCHEDULED,
        scheduledFor,
        scheduledAt: now,
        scheduledById: actor.id,
        version: { increment: 1 },
      },
    });

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: rfiId,
      packageId: updated.packageId,
      rfiId,
      action: 'RFI_SCHEDULED',
      field: 'status',
      oldValue: locked.status,
      newValue: RFI_STATUS.SCHEDULED,
      reason: `Scheduled for ${scheduledFor.toISOString()}`,
      actor,
    });

    return updated;
  });
}

export async function inspectRfi(actor, rfiId, payload) {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const locked = await lockRfiForUpdate(tx, rfiId, payload.version);
    assertTransitionAllowed(locked.status, RFI_STATUS.INSPECTED, actor.role);

    const updated = await tx.rfi.update({
      where: { id: rfiId },
      data: {
        status: RFI_STATUS.INSPECTED,
        inspectionNotes: payload.inspectionNotes,
        inspectedAt: now,
        inspectedById: actor.id,
        version: { increment: 1 },
      },
    });

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: rfiId,
      packageId: updated.packageId,
      rfiId,
      action: 'RFI_INSPECTED',
      field: 'status',
      oldValue: locked.status,
      newValue: RFI_STATUS.INSPECTED,
      reason: payload.inspectionNotes,
      actor,
    });

    return updated;
  });
}

export async function decideRfi(actor, rfiId, payload) {
  const now = new Date();
  const { decision, remarks, rejectionReason, approvedRanges, version } = payload;

  const targetStatus =
    decision === 'APPROVE'
      ? RFI_STATUS.APPROVED
      : decision === 'REJECT'
        ? RFI_STATUS.REJECTED
        : decision === 'PARTLY_APPROVE'
          ? RFI_STATUS.PARTLY_APPROVED
          : decision;

  return prisma.$transaction(async (tx) => {
    const locked = await lockRfiForUpdate(tx, rfiId, version);
    assertTransitionAllowed(locked.status, targetStatus, actor.role);

    const rfi = await tx.rfi.findUnique({
      where: { id: rfiId },
      include: {
        package: { include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } } },
        layer: true,
      },
    });
    const { zones } = buildZones(rfi.package, rfi.package.chainageEquations);

    if (targetStatus === RFI_STATUS.APPROVED) {
      const updated = await tx.rfi.update({
        where: { id: rfi.id },
        data: {
          status: RFI_STATUS.APPROVED,
          decisionRemarks: remarks || null,
          decidedAt: now,
          decidedById: actor.id,
          version: { increment: 1 },
        },
      });

      const seg = await tx.rfiApprovedSegment.create({
        data: {
          rfiId: rfi.id,
          packageId: rfi.packageId,
          layerId: rfi.layerId,
          startChainageM: rfi.startChainageM,
          endChainageM: rfi.endChainageM,
          startZone: rfi.startZone,
          endZone: rfi.endZone,
          physStartM: rfi.physStartM,
          physEndM: rfi.physEndM,
          status: 'ACTIVE',
          approvedAt: now,
          approvedById: actor.id,
        },
      });

      await writeAuditLog(tx, {
        entityType: 'RFI',
        entityId: rfi.id,
        packageId: rfi.packageId,
        rfiId: rfi.id,
        action: 'RFI_APPROVED',
        field: 'status',
        oldValue: locked.status,
        newValue: RFI_STATUS.APPROVED,
        reason: remarks || null,
        actor,
      });

      return { rfi: updated, approvedSegments: [seg], spawnedRevisions: [] };
    }

    if (targetStatus === RFI_STATUS.REJECTED) {
      if (!rejectionReason || !rejectionReason.trim()) {
        throw new ValidationError('Rejection reason is required when rejecting an RFI');
      }

      const updated = await tx.rfi.update({
        where: { id: rfi.id },
        data: {
          status: RFI_STATUS.REJECTED,
          rejectionReason,
          decisionRemarks: remarks || null,
          decidedAt: now,
          decidedById: actor.id,
          version: { increment: 1 },
        },
      });

      await writeAuditLog(tx, {
        entityType: 'RFI',
        entityId: rfi.id,
        packageId: rfi.packageId,
        rfiId: rfi.id,
        action: 'RFI_REJECTED',
        field: 'status',
        oldValue: locked.status,
        newValue: RFI_STATUS.REJECTED,
        reason: rejectionReason,
        actor,
      });

      return { rfi: updated, approvedSegments: [], spawnedRevisions: [] };
    }

    // PARTLY_APPROVED: split approved segment(s) and spawn revision(s) for rejected remainder(s)
    const resolvedApproved = (approvedRanges || []).map((rng) =>
      resolveRangeToPhysical(rng, rfi.package, rfi.package.chainageEquations)
    );

    const { approvedIntervals, rejectedIntervals } = computePartialApprovalSplit(
      { start: rfi.physStartM, end: rfi.physEndM },
      resolvedApproved,
      zones
    );

    const updated = await tx.rfi.update({
      where: { id: rfi.id },
      data: {
        status: RFI_STATUS.PARTLY_APPROVED,
        decisionRemarks: remarks || null,
        rejectionReason: rejectionReason || 'Partial approval: remaining stretch rejected for remediation',
        decidedAt: now,
        decidedById: actor.id,
        version: { increment: 1 },
      },
    });

    const createdSegments = [];
    for (const iv of approvedIntervals) {
      const s = physicalToStation(iv.start, zones, false);
      const e = physicalToStation(iv.end, zones, true);
      const seg = await tx.rfiApprovedSegment.create({
        data: {
          rfiId: rfi.id,
          packageId: rfi.packageId,
          layerId: rfi.layerId,
          startChainageM: s.stationM,
          endChainageM: e.stationM,
          startZone: s.zoneIndex,
          endZone: e.zoneIndex,
          physStartM: iv.start,
          physEndM: iv.end,
          status: 'ACTIVE',
          approvedAt: now,
          approvedById: actor.id,
        },
      });
      createdSegments.push(seg);
    }

    const maxRevAgg = await tx.rfi.aggregate({
      where: { baseNumber: rfi.baseNumber },
      _max: { revision: true },
    });
    let nextRev = (maxRevAgg._max.revision ?? 0) + 1;

    const spawnedRevisions = [];
    for (const rej of rejectedIntervals) {
      const s = physicalToStation(rej.start, zones, false);
      const e = physicalToStation(rej.end, zones, true);
      const revNumber = `${rfi.baseNumber}/R${nextRev}`;
      const child = await tx.rfi.create({
        data: {
          rfiNumber: revNumber,
          baseNumber: rfi.baseNumber,
          revision: nextRev,
          parentRfiId: rfi.id,
          packageId: rfi.packageId,
          layerId: rfi.layerId,
          startChainageM: s.stationM,
          endChainageM: e.stationM,
          startZone: s.zoneIndex,
          endZone: e.zoneIndex,
          physStartM: rej.start,
          physEndM: rej.end,
          status: RFI_STATUS.DRAFT,
          workDescription: `Remediation for rejected portion of ${rfi.rfiNumber} (${formatPhysicalRange(
            rej.start,
            rej.end,
            zones
          )})`,
          rejectionReason: rejectionReason || 'Rejected during partial approval',
          createdById: rfi.createdById,
        },
      });
      spawnedRevisions.push(child);

      await writeAuditLog(tx, {
        entityType: 'RFI',
        entityId: child.id,
        packageId: child.packageId,
        rfiId: child.id,
        action: 'RFI_SPLIT_REVISION_CREATED',
        field: 'rfiNumber',
        oldValue: rfi.rfiNumber,
        newValue: child.rfiNumber,
        reason: `Rejected portion ${formatPhysicalRange(rej.start, rej.end, zones)} split from partial approval`,
        actor,
      });

      nextRev += 1;
    }

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: rfi.id,
      packageId: rfi.packageId,
      rfiId: rfi.id,
      action: 'RFI_PARTLY_APPROVED',
      field: 'status',
      oldValue: locked.status,
      newValue: RFI_STATUS.PARTLY_APPROVED,
      reason: `Approved: ${approvedIntervals
        .map((iv) => formatPhysicalRange(iv.start, iv.end, zones))
        .join(', ')}. Rejected split into: ${spawnedRevisions.map((c) => c.rfiNumber).join(', ')}`,
      actor,
    });

    return {
      rfi: updated,
      approvedSegments: createdSegments,
      spawnedRevisions,
    };
  });
}

/**
 * Variant B: Revoke an approved stretch (due to failed lab test).
 * Splits partially-revoked approved segments if needed, drops progress immediately,
 * and flags every overlapping upper-layer RFI as atRisk = true.
 */
export async function revokeRfiApproval(actor, rfiId, payload) {
  if (actor.role !== ROLES.ENGINEER) {
    throw new ForbiddenError('Only Engineers can revoke an approved RFI stretch');
  }
  if (!payload.reason || !payload.reason.trim()) {
    throw new ValidationError('Revocation reason (e.g. failed lab test reference) is required');
  }

  const now = new Date();

  return prisma.$transaction(async (tx) => {
    await lockRfiForUpdate(tx, rfiId, payload.version);

    const rfi = await tx.rfi.findUnique({
      where: { id: rfiId },
      include: {
        package: { include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } } },
        layer: true,
        approvedSegments: { where: { status: 'ACTIVE' } },
      },
    });
    if (!rfi) throw new NotFoundError('RFI not found');
    if (rfi.approvedSegments.length === 0) {
      throw new BadRequestError('This RFI has no active approved segments to revoke');
    }

    const { zones } = buildZones(rfi.package, rfi.package.chainageEquations);

    let revokeStartM = rfi.physStartM;
    let revokeEndM = rfi.physEndM;
    if (payload.startChainage !== undefined && payload.endChainage !== undefined) {
      const resolved = resolveRangeToPhysical(
        {
          startChainage: payload.startChainage,
          endChainage: payload.endChainage,
          startZone: payload.startZone,
          endZone: payload.endZone,
        },
        rfi.package,
        rfi.package.chainageEquations
      );
      revokeStartM = resolved.physStartM;
      revokeEndM = resolved.physEndM;
    }

    const revokeRange = { start: revokeStartM, end: revokeEndM };
    const revokedSegments = [];

    for (const seg of rfi.approvedSegments) {
      if (!intervalsOverlap(revokeRange, seg)) continue;

      const overlapStart = Math.max(seg.physStartM, revokeRange.start);
      const overlapEnd = Math.min(seg.physEndM, revokeRange.end);

      // Left intact remainder
      if (seg.physStartM < overlapStart) {
        const s = physicalToStation(seg.physStartM, zones, false);
        const e = physicalToStation(overlapStart, zones, true);
        await tx.rfiApprovedSegment.create({
          data: {
            rfiId: seg.rfiId,
            packageId: seg.packageId,
            layerId: seg.layerId,
            startChainageM: s.stationM,
            endChainageM: e.stationM,
            startZone: s.zoneIndex,
            endZone: e.zoneIndex,
            physStartM: seg.physStartM,
            physEndM: overlapStart,
            status: 'ACTIVE',
            approvedAt: seg.approvedAt,
            approvedById: seg.approvedById,
          },
        });
      }

      // Right intact remainder
      if (overlapEnd < seg.physEndM) {
        const s = physicalToStation(overlapEnd, zones, false);
        const e = physicalToStation(seg.physEndM, zones, true);
        await tx.rfiApprovedSegment.create({
          data: {
            rfiId: seg.rfiId,
            packageId: seg.packageId,
            layerId: seg.layerId,
            startChainageM: s.stationM,
            endChainageM: e.stationM,
            startZone: s.zoneIndex,
            endZone: e.zoneIndex,
            physStartM: overlapEnd,
            physEndM: seg.physEndM,
            status: 'ACTIVE',
            approvedAt: seg.approvedAt,
            approvedById: seg.approvedById,
          },
        });
      }

      // Convert original segment to the exact REVOKED stretch
      const rs = physicalToStation(overlapStart, zones, false);
      const re = physicalToStation(overlapEnd, zones, true);
      const updatedSeg = await tx.rfiApprovedSegment.update({
        where: { id: seg.id },
        data: {
          startChainageM: rs.stationM,
          endChainageM: re.stationM,
          startZone: rs.zoneIndex,
          endZone: re.zoneIndex,
          physStartM: overlapStart,
          physEndM: overlapEnd,
          status: 'REVOKED',
          revokedAt: now,
          revokedById: actor.id,
          revocationReason: payload.reason,
        },
      });
      revokedSegments.push(updatedSeg);
    }

    if (revokedSegments.length === 0) {
      throw new ValidationError('Specified revocation stretch does not overlap any active approved segment on this RFI');
    }

    await tx.rfi.update({
      where: { id: rfi.id },
      data: { version: { increment: 1 } },
    });

    await writeAuditLog(tx, {
      entityType: 'RFI',
      entityId: rfi.id,
      packageId: rfi.packageId,
      rfiId: rfi.id,
      action: 'APPROVAL_REVOKED',
      field: 'approvedSegments',
      oldValue: 'ACTIVE',
      newValue: `REVOKED (${formatPhysicalRange(revokeStartM, revokeEndM, zones)})`,
      reason: payload.reason,
      actor,
    });

    // Flag all overlapping upper-layer RFIs (non-rejected) as atRisk
    const overlappingUpperRfis = await tx.rfi.findMany({
      where: {
        packageId: rfi.packageId,
        layer: { sequenceOrder: { gt: rfi.layer.sequenceOrder } },
        status: { not: RFI_STATUS.REJECTED },
        physStartM: { lt: revokeEndM },
        physEndM: { gt: revokeStartM },
      },
    });

    const flaggedReason = `Lower layer ${rfi.layer.name} (${rfi.rfiNumber}) revoked on ${formatPhysicalRange(
      revokeStartM,
      revokeEndM,
      zones
    )}: ${payload.reason}`;

    for (const upper of overlappingUpperRfis) {
      await tx.rfi.update({
        where: { id: upper.id },
        data: {
          atRisk: true,
          atRiskReason: flaggedReason,
          version: { increment: 1 },
        },
      });

      await writeAuditLog(tx, {
        entityType: 'RFI',
        entityId: upper.id,
        packageId: upper.packageId,
        rfiId: upper.id,
        action: 'RFI_FLAGGED_AT_RISK',
        field: 'atRisk',
        oldValue: String(upper.atRisk),
        newValue: 'true',
        reason: flaggedReason,
        actor,
      });
    }

    return {
      revokedSegments,
      flaggedUpperRfiCount: overlappingUpperRfis.length,
      flaggedUpperRfis: overlappingUpperRfis.map((u) => u.rfiNumber),
    };
  });
}
