import { prisma } from '../lib/prisma.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../lib/errors.js';
import { unionLengthM } from './chainageService.js';
import { ROLES } from './stateMachineService.js';
import { writeAuditLog } from './auditService.js';

function normalizeMonthStart(monthStr) {
  // Accepts YYYY-MM or YYYY-MM-DD
  const match = /^(\d{4})-(\d{2})/.exec(String(monthStr).trim());
  if (!match) {
    throw new ValidationError(`Invalid month format "${monthStr}". Expected YYYY-MM`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1, 0, 0, 0, 0));
}

function endOfMonthUtc(monthStart) {
  return new Date(
    Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0, 23, 59, 59, 999)
  );
}

export async function importMonthlyPlan(actor, { packageId, entries }) {
  if (actor.role !== ROLES.PROJECT_MANAGER) {
    throw new ForbiddenError('Only Project Managers can upload monthly plans');
  }

  return prisma.$transaction(async (tx) => {
    const pkg = await tx.package.findUnique({ where: { id: packageId } });
    if (!pkg) throw new NotFoundError('Package not found');

    const layers = await tx.layer.findMany();
    const layerByCode = new Map(layers.map((l) => [l.code.toUpperCase(), l]));
    const layerById = new Map(layers.map((l) => [l.id, l]));

    const touchedLayerIds = new Set();

    for (const entry of entries) {
      const layer = entry.layerId
        ? layerById.get(entry.layerId)
        : layerByCode.get(String(entry.layerCode || '').toUpperCase());
      if (!layer) {
        throw new ValidationError(`Unknown layer in plan entry: ${entry.layerCode || entry.layerId}`);
      }
      const monthDate = normalizeMonthStart(entry.month);
      const plannedKm = Number(entry.plannedKm);
      if (!Number.isFinite(plannedKm) || plannedKm < 0) {
        throw new ValidationError(`Invalid plannedKm value: ${entry.plannedKm}`);
      }

      touchedLayerIds.add(layer.id);

      await tx.monthlyPlan.upsert({
        where: {
          packageId_layerId_month: {
            packageId,
            layerId: layer.id,
            month: monthDate,
          },
        },
        update: {
          plannedKm,
          uploadedById: actor.id,
        },
        create: {
          packageId,
          layerId: layer.id,
          month: monthDate,
          plannedKm,
          cumulativePlannedKm: plannedKm,
          uploadedById: actor.id,
        },
      });
    }

    // Recompute cumulativePlannedKm chronologically per touched layer
    for (const layerId of touchedLayerIds) {
      const rows = await tx.monthlyPlan.findMany({
        where: { packageId, layerId },
        orderBy: { month: 'asc' },
      });
      let running = 0;
      for (const row of rows) {
        running = Number((running + row.plannedKm).toFixed(3));
        await tx.monthlyPlan.update({
          where: { id: row.id },
          data: { cumulativePlannedKm: running },
        });
      }
    }

    await writeAuditLog(tx, {
      entityType: 'MONTHLY_PLAN',
      entityId: packageId,
      packageId,
      action: 'MONTHLY_PLAN_IMPORTED',
      field: 'entriesCount',
      oldValue: null,
      newValue: String(entries.length),
      reason: `Imported ${entries.length} monthly plan records`,
      actor,
    });

    return { importedCount: entries.length };
  });
}

/**
 * Compute planned vs actual cumulative km over time and days behind per layer.
 */
export async function getPlannedVsActual(packageId, now = new Date()) {
  const pkg = await prisma.package.findUnique({ where: { id: packageId } });
  if (!pkg) throw new NotFoundError('Package not found');

  const [layers, plans, segments] = await Promise.all([
    prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } }),
    prisma.monthlyPlan.findMany({
      where: { packageId },
      orderBy: { month: 'asc' },
    }),
    prisma.rfiApprovedSegment.findMany({
      where: { packageId },
      select: {
        layerId: true,
        physStartM: true,
        physEndM: true,
        approvedAt: true,
        revokedAt: true,
      },
    }),
  ]);

  const uniqueMonths = Array.from(new Set(plans.map((p) => p.month.toISOString()))).sort();

  const timeSeries = uniqueMonths.map((isoMonth) => {
    const monthStart = new Date(isoMonth);
    const cutoff = endOfMonthUtc(monthStart);
    const label = isoMonth.slice(0, 7);

    const point = { month: label };
    for (const layer of layers) {
      const planRow = plans.find(
        (p) => p.layerId === layer.id && p.month.toISOString() === isoMonth
      );
      const activeAtCutoff = segments.filter(
        (s) =>
          s.layerId === layer.id &&
          new Date(s.approvedAt) <= cutoff &&
          (!s.revokedAt || new Date(s.revokedAt) > cutoff)
      );
      const actualCumKm = Number((unionLengthM(activeAtCutoff) / 1000).toFixed(3));
      point[`${layer.code}_planned`] = planRow ? planRow.cumulativePlannedKm : null;
      point[`${layer.code}_actual`] = actualCumKm;
    }
    return point;
  });

  const layerStatus = layers.map((layer) => {
    const layerPlans = plans
      .filter((p) => p.layerId === layer.id)
      .sort((a, b) => a.month - b.month);

    const activeNow = segments.filter(
      (s) =>
        s.layerId === layer.id &&
        new Date(s.approvedAt) <= now &&
        (!s.revokedAt || new Date(s.revokedAt) > now)
    );
    const actualKm = Number((unionLengthM(activeNow) / 1000).toFixed(3));

    if (layerPlans.length === 0) {
      return {
        layerId: layer.id,
        code: layer.code,
        name: layer.name,
        plannedToDateKm: 0,
        actualKm,
        varianceKm: actualKm,
        daysBehind: 0,
      };
    }

    // Build piecewise points: [(firstMonthStart, 0), (endOfMonth1, cum1), ...]
    const curve = [
      { time: layerPlans[0].month.getTime(), km: 0 },
      ...layerPlans.map((p) => ({
        time: endOfMonthUtc(p.month).getTime(),
        km: p.cumulativePlannedKm,
      })),
    ];

    const nowMs = now.getTime();
    let plannedToDateKm = 0;

    if (nowMs <= curve[0].time) {
      plannedToDateKm = 0;
    } else if (nowMs >= curve[curve.length - 1].time) {
      plannedToDateKm = curve[curve.length - 1].km;
    } else {
      for (let i = 1; i < curve.length; i += 1) {
        if (nowMs <= curve[i].time) {
          const spanMs = curve[i].time - curve[i - 1].time;
          const frac = spanMs > 0 ? (nowMs - curve[i - 1].time) / spanMs : 1;
          plannedToDateKm = Number(
            (curve[i - 1].km + frac * (curve[i].km - curve[i - 1].km)).toFixed(3)
          );
          break;
        }
      }
    }

    let daysBehind = 0;
    if (actualKm < plannedToDateKm) {
      // Find earliest/equivalent timestamp on planned curve where planned == actualKm
      let equivMs = curve[0].time;
      for (let i = 1; i < curve.length; i += 1) {
        if (actualKm <= curve[i].km) {
          const deltaKm = curve[i].km - curve[i - 1].km;
          const frac = deltaKm > 0 ? (actualKm - curve[i - 1].km) / deltaKm : 0;
          equivMs = curve[i - 1].time + frac * (curve[i].time - curve[i - 1].time);
          break;
        }
      }
      const refNow = Math.min(nowMs, curve[curve.length - 1].time);
      daysBehind = Math.max(0, Math.round((refNow - equivMs) / (24 * 3600 * 1000)));
    }

    return {
      layerId: layer.id,
      code: layer.code,
      name: layer.name,
      plannedToDateKm,
      actualKm,
      varianceKm: Number((actualKm - plannedToDateKm).toFixed(3)),
      daysBehind,
    };
  });

  return {
    packageId,
    timeSeries,
    layerStatus,
    plans,
  };
}
