import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getProgressSummary, getStripData, getStuckStretches } from '../services/progressService.js';
import { assertPackageAccess } from '../services/packageAccessService.js';
import { BadRequestError } from '../lib/errors.js';

const router = Router();

router.get('/summary', requireAuth, async (req, res, next) => {
  try {
    const { packageId, asOf } = req.query;
    if (!packageId) throw new BadRequestError('packageId query parameter is required');
    await assertPackageAccess(req.user, String(packageId));
    const summary = await getProgressSummary({
      packageId: String(packageId),
      asOf: asOf ? String(asOf) : null,
    });
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

router.get('/strip', requireAuth, async (req, res, next) => {
  try {
    const { packageId, asOf } = req.query;
    if (!packageId) throw new BadRequestError('packageId query parameter is required');
    await assertPackageAccess(req.user, String(packageId));
    const strip = await getStripData({
      packageId: String(packageId),
      asOf: asOf ? String(asOf) : null,
    });
    res.json(strip);
  } catch (err) {
    next(err);
  }
});

router.get('/stuck', requireAuth, async (req, res, next) => {
  try {
    const { packageId } = req.query;
    if (!packageId) throw new BadRequestError('packageId query parameter is required');
    await assertPackageAccess(req.user, String(packageId));
    const stuck = await getStuckStretches({ packageId: String(packageId) });
    res.json(stuck);
  } catch (err) {
    next(err);
  }
});

export default router;
