import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { updateLayerConfigSchema } from '../validators/schemas.js';
import { ROLES } from '../services/stateMachineService.js';
import { writeAuditLog } from '../services/auditService.js';

const router = Router();

router.get('/', requireAuth, async (_req, res, next) => {
  try {
    const layers = await prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } });
    res.json({ layers });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/order',
  requireAuth,
  requireRole(ROLES.ADMIN),
  validateBody(updateLayerConfigSchema),
  async (req, res, next) => {
    try {
      const updated = await prisma.$transaction(async (tx) => {
        // Temporarily shift sequenceOrder to avoid unique collisions while reordering
        const existing = await tx.layer.findMany();
        for (const l of existing) {
          await tx.layer.update({
            where: { id: l.id },
            data: { sequenceOrder: l.sequenceOrder + 1000 },
          });
        }

        const results = [];
        for (const item of req.body.layers) {
          if (item.id) {
            const row = await tx.layer.update({
              where: { id: item.id },
              data: {
                code: item.code.toUpperCase(),
                name: item.name,
                sequenceOrder: item.sequenceOrder,
                curingHours: item.curingHours,
                minLengthM: item.minLengthM,
                colorHex: item.colorHex,
              },
            });
            results.push(row);
          } else {
            const row = await tx.layer.upsert({
              where: { code: item.code.toUpperCase() },
              update: {
                name: item.name,
                sequenceOrder: item.sequenceOrder,
                curingHours: item.curingHours,
                minLengthM: item.minLengthM,
                colorHex: item.colorHex,
              },
              create: {
                code: item.code.toUpperCase(),
                name: item.name,
                sequenceOrder: item.sequenceOrder,
                curingHours: item.curingHours,
                minLengthM: item.minLengthM,
                colorHex: item.colorHex,
              },
            });
            results.push(row);
          }
        }

        await writeAuditLog(tx, {
          entityType: 'LAYER_CONFIG',
          entityId: 'GLOBAL',
          action: 'LAYERS_UPDATED',
          field: 'layers',
          newValue: results.map((r) => ({
            code: r.code,
            order: r.sequenceOrder,
            curingHours: r.curingHours,
            minLengthM: r.minLengthM,
          })),
          actor: req.user,
        });

        return results.sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      });

      res.json({ layers: updated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
