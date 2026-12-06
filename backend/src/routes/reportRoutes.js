import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { generateWeeklyProgressPdfBuffer } from '../services/reportService.js';
import { assertPackageAccess } from '../services/packageAccessService.js';
import { BadRequestError } from '../lib/errors.js';

const router = Router();

router.get('/weekly-pdf', requireAuth, async (req, res, next) => {
  try {
    const { packageId } = req.query;
    if (!packageId) throw new BadRequestError('packageId query parameter is required');
    await assertPackageAccess(req.user, String(packageId));
    const buffer = await generateWeeklyProgressPdfBuffer(String(packageId));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="weekly-progress-${packageId}.pdf"`
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

export default router;
