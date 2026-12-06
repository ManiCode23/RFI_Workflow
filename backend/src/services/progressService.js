import { prisma } from '../lib/prisma.js';
import { NotFoundError } from '../lib/errors.js';
import {
  buildZones,
  formatChainage,
  formatPhysicalRange,
  mergeIntervals,
  subtractIntervals,
  unionLengthM,
} from './chainageService.js';
import { OPEN_RFI_STATUSES, RFI_STATUS } from './stateMachineService.js';

function parseAsOfDate(asOf) {
  if (!asOf) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
    return new Date(`${asOf}T23:59:59.999Z`);
  }
  const d = new Date(asOf);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function getProgressSummary({ packageId, asOf = null }) {
  const pkg = await prisma.package.findUnique({
    where: { id: packageId },
    include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
  });
  if (!pkg) throw new NotFoundError('Package not found');

  const { totalPhysicalLengthM } = buildZones(pkg, pkg.chainageEquations);
  const totalKm = Number((totalPhysicalLengthM / 1000).toFixed(3));
  const asOfDate = parseAsOfDate(asOf);

  const layers = await prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } });

  const segmentWhere = { packageId };
  if (asOfDate) {
    segmentWhere.approvedAt = { lte: asOfDate };
    segmentWhere.OR = [{ revokedAt: null }, { revokedAt: { gt: asOfDate } }];
  } else {
    segmentWhere.status = 'ACTIVE';
  }

  const [segments, rfis] = await Promise.all([
    prisma.rfiApprovedSegment.findMany({
      where: segmentWhere,
      select: { layerId: true, physStartM: true, physEndM: true },
    }),
    prisma.rfi.findMany({
      where: {
        packageId,
        ...(asOfDate ? { createdAt: { lte: asOfDate } } : {}),
      },
      select: { id: true, layerId: true, status: true, atRisk: true },
    }),
  ]);

  const layerSummaries = layers.map((layer) => {
    const layerSegs = segments.filter((s) => s.layerId === layer.id);
    const metersDone = unionLengthM(layerSegs);
    const kmDone = Number((metersDone / 1000).toFixed(3));
    const percentComplete =
      totalPhysicalLengthM > 0 ? Number(((metersDone / totalPhysicalLengthM) * 100).toFixed(1)) : 0;

    const layerRfis = rfis.filter((r) => r.layerId === layer.id);
    return {
      layerId: layer.id,
      code: layer.code,
      name: layer.name,
      sequenceOrder: layer.sequenceOrder,
      curingHours: layer.curingHours,
      minLengthM: layer.minLengthM,
      colorHex: layer.colorHex,
      kmDone,
      metersDone,
      totalKm,
      percentComplete,
      openCount: layerRfis.filter((r) => OPEN_RFI_STATUSES.includes(r.status)).length,
      approvedCount: layerRfis.filter(
        (r) => r.status === RFI_STATUS.APPROVED || r.status === RFI_STATUS.PARTLY_APPROVED
      ).length,
      rejectedCount: layerRfis.filter((r) => r.status === RFI_STATUS.REJECTED).length,
      atRiskCount: layerRfis.filter((r) => r.atRisk).length,
    };
  });

  const overallPercent =
    layerSummaries.length > 0
      ? Number(
          (
            layerSummaries.reduce((acc, l) => acc + l.percentComplete, 0) / layerSummaries.length
          ).toFixed(1)
        )
      : 0;

  return {
    package: {
      id: pkg.id,
      code: pkg.code,
      name: pkg.name,
      startChainage: formatChainage(pkg.startChainageM),
      endChainage: formatChainage(pkg.endChainageM),
      totalPhysicalLengthM,
      totalKm,
    },
    asOf: asOfDate ? asOfDate.toISOString() : null,
    overallPercent,
    layers: layerSummaries,
  };
}

/**
 * Generate strip-view data: every layer partitioned into color-coded status segments
 * across [0, totalPhysicalLengthM) plus realignment markers and clickable RFI associations.
 */
export async function getStripData({ packageId, asOf = null }) {
  const pkg = await prisma.package.findUnique({
    where: { id: packageId },
    include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
  });
  if (!pkg) throw new NotFoundError('Package not found');

  const { zones, totalPhysicalLengthM } = buildZones(pkg, pkg.chainageEquations);
  const asOfDate = parseAsOfDate(asOf);

  const layers = await prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } });

  const segmentWhere = { packageId };
  if (asOfDate) {
    segmentWhere.approvedAt = { lte: asOfDate };
    segmentWhere.OR = [{ revokedAt: null }, { revokedAt: { gt: asOfDate } }];
  } else {
    segmentWhere.status = 'ACTIVE';
  }

  const [activeSegments, revokedSegments, rfis] = await Promise.all([
    prisma.rfiApprovedSegment.findMany({
      where: segmentWhere,
      include: { rfi: { select: { id: true, rfiNumber: true, atRisk: true } } },
    }),
    prisma.rfiApprovedSegment.findMany({
      where: {
        packageId,
        status: 'REVOKED',
        ...(asOfDate ? { revokedAt: { lte: asOfDate } } : {}),
      },
      include: { rfi: { select: { id: true, rfiNumber: true } } },
    }),
    prisma.rfi.findMany({
      where: {
        packageId,
        ...(asOfDate ? { createdAt: { lte: asOfDate } } : {}),
      },
      select: {
        id: true,
        rfiNumber: true,
        layerId: true,
        status: true,
        physStartM: true,
        physEndM: true,
        startChainageM: true,
        endChainageM: true,
        atRisk: true,
        atRiskReason: true,
        submittedAt: true,
        decidedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const fullRange = { start: 0, end: totalPhysicalLengthM };

  const stripLayers = layers.map((layer) => {
    const layerRfis = rfis.filter((r) => r.layerId === layer.id);
    const layerApproved = activeSegments.filter((s) => s.layerId === layer.id);
    const layerOpen = layerRfis.filter((r) => OPEN_RFI_STATUSES.includes(r.status));
    const layerRejected = layerRfis.filter((r) => r.status === RFI_STATUS.REJECTED);
    const layerRevoked = revokedSegments.filter((s) => s.layerId === layer.id);

    const approvedMerged = mergeIntervals(layerApproved);
    const afterApproved = subtractIntervals(fullRange, approvedMerged);

    const openIntervals = [];
    for (const rem of afterApproved) {
      for (const r of layerOpen) {
        const s = Math.max(rem.start, r.physStartM);
        const e = Math.min(rem.end, r.physEndM);
        if (e > s) openIntervals.push({ start: s, end: e });
      }
    }
    const openMerged = mergeIntervals(openIntervals);

    const afterOpen = subtractIntervals(fullRange, [...approvedMerged, ...openMerged]);
    const revokedIntervals = [];
    for (const rem of afterOpen) {
      for (const rev of layerRevoked) {
        const s = Math.max(rem.start, rev.physStartM);
        const e = Math.min(rem.end, rev.physEndM);
        if (e > s) revokedIntervals.push({ start: s, end: e });
      }
    }
    const revokedMerged = mergeIntervals(revokedIntervals);

    const afterRevoked = subtractIntervals(fullRange, [
      ...approvedMerged,
      ...openMerged,
      ...revokedMerged,
    ]);
    const rejectedIntervals = [];
    for (const rem of afterRevoked) {
      for (const rej of layerRejected) {
        const s = Math.max(rem.start, rej.physStartM);
        const e = Math.min(rem.end, rej.physEndM);
        if (e > s) rejectedIntervals.push({ start: s, end: e });
      }
    }
    const rejectedMerged = mergeIntervals(rejectedIntervals);

    const notStartedMerged = subtractIntervals(fullRange, [
      ...approvedMerged,
      ...openMerged,
      ...revokedMerged,
      ...rejectedMerged,
    ]);

    const attachRfis = (intervals, stripStatus) =>
      intervals.map((iv) => {
        const matchingRfis = layerRfis.filter(
          (r) => r.physStartM < iv.end && iv.start < r.physEndM
        );
        return {
          physStartM: iv.start,
          physEndM: iv.end,
          lengthM: iv.end - iv.start,
          label: formatPhysicalRange(iv.start, iv.end, zones),
          status: stripStatus,
          atRisk: matchingRfis.some((r) => r.atRisk),
          rfis: matchingRfis.map((r) => ({
            id: r.id,
            rfiNumber: r.rfiNumber,
            status: r.status,
            atRisk: r.atRisk,
            rangeLabel: formatPhysicalRange(r.physStartM, r.physEndM, zones),
          })),
        };
      });

    const segments = [
      ...attachRfis(approvedMerged, 'APPROVED'),
      ...attachRfis(openMerged, 'UNDER_INSPECTION'),
      ...attachRfis(revokedMerged, 'REVOKED'),
      ...attachRfis(rejectedMerged, 'REJECTED'),
      ...attachRfis(notStartedMerged, 'NOT_STARTED'),
    ].sort((a, b) => a.physStartM - b.physStartM);

    return {
      layerId: layer.id,
      code: layer.code,
      name: layer.name,
      sequenceOrder: layer.sequenceOrder,
      kmDone: Number((unionLengthM(approvedMerged) / 1000).toFixed(3)),
      segments,
    };
  });

  const realignmentMarkers = pkg.chainageEquations.map((eq, idx) => ({
    sequenceOrder: eq.sequenceOrder,
    physM: zones[idx]?.physEndM ?? eq.backChainageM,
    backChainage: formatChainage(eq.backChainageM),
    aheadChainage: formatChainage(eq.aheadChainageM),
    description: eq.description || `Equation ${formatChainage(eq.backChainageM)} = ${formatChainage(eq.aheadChainageM)}`,
  }));

  return {
    packageId: pkg.id,
    packageCode: pkg.code,
    packageName: pkg.name,
    totalPhysicalLengthM,
    zones,
    realignmentMarkers,
    layers: stripLayers,
  };
}

/**
 * Core Req #6: Stuck stretches & SLA breaches:
 * 1) Stretches where a layer was approved > 30 days ago and the next layer hasn't started.
 * 2) RFIs waiting > 48 hours for inspection (SUBMITTED or SCHEDULED).
 * 3) Upper-layer RFIs flagged atRisk due to Variant B revocations.
 */
export async function getStuckStretches({ packageId }) {
  const pkg = await prisma.package.findUnique({
    where: { id: packageId },
    include: { chainageEquations: { orderBy: { sequenceOrder: 'asc' } } },
  });
  if (!pkg) throw new NotFoundError('Package not found');

  const { zones } = buildZones(pkg, pkg.chainageEquations);
  const layers = await prisma.layer.findMany({ orderBy: { sequenceOrder: 'asc' } });

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const fortyEightHoursAgo = new Date(now.getTime() - 48 * 3600 * 1000);

  const [activeSegments, allRfis] = await Promise.all([
    prisma.rfiApprovedSegment.findMany({
      where: { packageId, status: 'ACTIVE' },
      include: { rfi: { select: { id: true, rfiNumber: true } } },
      orderBy: { approvedAt: 'asc' },
    }),
    prisma.rfi.findMany({
      where: { packageId },
      include: {
        layer: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { submittedAt: 'asc' },
    }),
  ]);

  const idleApprovedStretches = [];

  for (let i = 0; i < layers.length - 1; i += 1) {
    const lowerLayer = layers[i];
    const nextLayer = layers[i + 1];

    const oldApproved = activeSegments.filter(
      (s) => s.layerId === lowerLayer.id && new Date(s.approvedAt) <= thirtyDaysAgo
    );
    if (oldApproved.length === 0) continue;

    const nextLayerStartedIntervals = [
      ...allRfis
        .filter((r) => r.layerId === nextLayer.id && OPEN_RFI_STATUSES.includes(r.status))
        .map((r) => ({ start: r.physStartM, end: r.physEndM })),
      ...activeSegments
        .filter((s) => s.layerId === nextLayer.id)
        .map((s) => ({ start: s.physStartM, end: s.physEndM })),
    ];

    for (const seg of oldApproved) {
      const unstarted = subtractIntervals(
        { start: seg.physStartM, end: seg.physEndM },
        nextLayerStartedIntervals
      );
      for (const gap of unstarted) {
        const daysSinceApproved = Math.floor(
          (now.getTime() - new Date(seg.approvedAt).getTime()) / (24 * 3600 * 1000)
        );
        idleApprovedStretches.push({
          approvedLayerId: lowerLayer.id,
          approvedLayerName: lowerLayer.name,
          nextLayerId: nextLayer.id,
          nextLayerName: nextLayer.name,
          rfiId: seg.rfi.id,
          rfiNumber: seg.rfi.rfiNumber,
          physStartM: gap.start,
          physEndM: gap.end,
          lengthKm: Number(((gap.end - gap.start) / 1000).toFixed(3)),
          rangeLabel: formatPhysicalRange(gap.start, gap.end, zones),
          approvedAt: seg.approvedAt,
          daysSinceApproved,
        });
      }
    }
  }

  const overdueInspections = allRfis
    .filter((r) => {
      if (r.status !== RFI_STATUS.SUBMITTED && r.status !== RFI_STATUS.SCHEDULED) return false;
      const refTime = r.submittedAt || r.createdAt;
      return new Date(refTime) <= fortyEightHoursAgo;
    })
    .map((r) => {
      const refTime = new Date(r.submittedAt || r.createdAt);
      const hoursWaiting = Math.floor((now.getTime() - refTime.getTime()) / (3600 * 1000));
      return {
        id: r.id,
        rfiNumber: r.rfiNumber,
        layerName: r.layer.name,
        status: r.status,
        rangeLabel: formatPhysicalRange(r.physStartM, r.physEndM, zones),
        submittedAt: refTime,
        scheduledFor: r.scheduledFor,
        hoursWaiting,
        createdBy: r.createdBy.name,
      };
    });

  const atRiskRfis = allRfis
    .filter((r) => r.atRisk)
    .map((r) => ({
      id: r.id,
      rfiNumber: r.rfiNumber,
      layerName: r.layer.name,
      status: r.status,
      rangeLabel: formatPhysicalRange(r.physStartM, r.physEndM, zones),
      atRiskReason: r.atRiskReason,
    }));

  return {
    packageId: pkg.id,
    packageCode: pkg.code,
    idleApprovedStretches,
    overdueInspections,
    atRiskRfis,
  };
}
