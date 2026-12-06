import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import {
  assertPackageAccess,
  getAccessiblePackageIds,
} from '../services/packageAccessService.js';
import { ROLES } from '../services/stateMachineService.js';

const router = Router();

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const { entityType, entityId, packageId, rfiId, limit = '100' } = req.query;
    const where = {};
    if (entityType) where.entityType = String(entityType);
    if (entityId) where.entityId = String(entityId);
    if (rfiId) where.rfiId = String(rfiId);

    if (req.user.role !== ROLES.ADMIN) {
      if (packageId) {
        await assertPackageAccess(req.user, String(packageId));
        where.packageId = String(packageId);
      } else if (rfiId) {
        const rfi = await prisma.rfi.findUnique({
          where: { id: String(rfiId) },
          select: { packageId: true },
        });
        if (rfi) {
          await assertPackageAccess(req.user, rfi.packageId);
        }
      } else {
        const accessibleIds = await getAccessiblePackageIds(req.user);
        where.OR = [
          { packageId: { in: accessibleIds } },
          { rfi: { packageId: { in: accessibleIds } } },
        ];
      }
    } else if (packageId) {
      where.packageId = String(packageId);
    }

    const logs = await prisma.auditLog.findMany({
      where,
      include: {
        actor: { select: { id: true, name: true, email: true, role: true } },
        rfi: { select: { id: true, rfiNumber: true } },
        package: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(limit) || 100, 500),
    });

    res.json({ logs });
  } catch (err) {
    next(err);
  }
});

export default router;
