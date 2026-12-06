import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { NotFoundError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import {
  createRfiSchema,
  decideRfiSchema,
  inspectRfiSchema,
  reviseRfiSchema,
  revokeRfiSchema,
  scheduleRfiSchema,
  updateDraftRfiSchema,
  versionedActionSchema,
} from '../validators/schemas.js';
import {
  createRfi,
  decideRfi,
  getRfiById,
  inspectRfi,
  listRfis,
  reviseRejectedRfi,
  revokeRfiApproval,
  scheduleRfi,
  submitRfi,
  updateDraftRfi,
} from '../services/rfiService.js';
import { ROLES } from '../services/stateMachineService.js';
import {
  assertPackageAccess,
  getAccessiblePackageIds,
} from '../services/packageAccessService.js';

const router = Router();

async function ensureRfiPackageAccess(user, rfiId) {
  const rfi = await prisma.rfi.findUnique({
    where: { id: rfiId },
    select: { id: true, packageId: true },
  });
  if (!rfi) {
    throw new NotFoundError('RFI not found');
  }
  await assertPackageAccess(user, rfi.packageId);
  return rfi;
}

router.get('/', requireAuth, async (req, res, next) => {
  try {
    let allowedPackageIds = null;
    if (req.query.packageId) {
      await assertPackageAccess(req.user, String(req.query.packageId));
    } else {
      allowedPackageIds = await getAccessiblePackageIds(req.user);
    }
    const rfis = await listRfis({ ...req.query, allowedPackageIds });
    res.json({ rfis });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const rfi = await getRfiById(req.params.id);
    await assertPackageAccess(req.user, rfi.packageId);
    res.json({ rfi });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  requireAuth,
  requireRole(ROLES.CONTRACTOR),
  validateBody(createRfiSchema),
  async (req, res, next) => {
    try {
      await assertPackageAccess(req.user, req.body.packageId);
      const rfi = await createRfi(req.user, req.body);
      res.status(201).json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  '/:id',
  requireAuth,
  requireRole(ROLES.CONTRACTOR),
  validateBody(updateDraftRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const rfi = await updateDraftRfi(req.user, req.params.id, req.body);
      res.json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/submit',
  requireAuth,
  requireRole(ROLES.CONTRACTOR),
  validateBody(versionedActionSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const rfi = await submitRfi(req.user, req.params.id, req.body);
      res.json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/revise',
  requireAuth,
  requireRole(ROLES.CONTRACTOR),
  validateBody(reviseRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const rfi = await reviseRejectedRfi(req.user, req.params.id, req.body);
      res.status(201).json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/schedule',
  requireAuth,
  requireRole(ROLES.ENGINEER),
  validateBody(scheduleRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const rfi = await scheduleRfi(req.user, req.params.id, req.body);
      res.json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/inspect',
  requireAuth,
  requireRole(ROLES.ENGINEER),
  validateBody(inspectRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const rfi = await inspectRfi(req.user, req.params.id, req.body);
      res.json({ rfi });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/decide',
  requireAuth,
  requireRole(ROLES.ENGINEER),
  validateBody(decideRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const result = await decideRfi(req.user, req.params.id, req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/:id/revoke',
  requireAuth,
  requireRole(ROLES.ENGINEER),
  validateBody(revokeRfiSchema),
  async (req, res, next) => {
    try {
      await ensureRfiPackageAccess(req.user, req.params.id);
      const result = await revokeRfiApproval(req.user, req.params.id, req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
