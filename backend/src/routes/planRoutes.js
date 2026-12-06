import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { importMonthlyPlanSchema } from '../validators/schemas.js';
import { getPlannedVsActual, importMonthlyPlan } from '../services/planService.js';
import { assertPackageAccess } from '../services/packageAccessService.js';
import { ROLES } from '../services/stateMachineService.js';
import { BadRequestError } from '../lib/errors.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const { packageId } = req.query;
    if (!packageId) throw new BadRequestError('packageId query parameter is required');
    await assertPackageAccess(req.user, String(packageId));
    const data = await getPlannedVsActual(String(packageId));
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/import',
  requireAuth,
  requireRole(ROLES.PROJECT_MANAGER),
  validateBody(importMonthlyPlanSchema),
  async (req, res, next) => {
    try {
      await assertPackageAccess(req.user, req.body.packageId);
      const result = await importMonthlyPlan(req.user, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
