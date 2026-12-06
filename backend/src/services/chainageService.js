import { ValidationError } from '../lib/errors.js';

/**
 * Parse a chainage string like "12+500" or numeric meters (e.g. 12500) into integer meters.
 */
export function parseChainage(input) {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input < 0) {
      throw new ValidationError(`Invalid chainage meters: ${input}`);
    }
    return input;
  }

  if (typeof input !== 'string') {
    throw new ValidationError('Chainage must be a string in km+mmm format (e.g. 12+500) or integer meters');
  }

  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }

  const match = /^(\d+)\+(\d{3})$/.exec(trimmed);
  if (!match) {
    throw new ValidationError(`Invalid chainage format "${input}". Expected format like 12+500`);
  }

  const km = Number.parseInt(match[1], 10);
  const meters = Number.parseInt(match[2], 10);
  return km * 1000 + meters;
}

/**
 * Format integer meters into chainage string "12+500".
 */
export function formatChainage(meters) {
  const m = Math.round(meters);
  const km = Math.floor(m / 1000);
  const rem = m % 1000;
  return `${km}+${String(rem).padStart(3, '0')}`;
}

/**
 * Build linear physical alignment zones for a package considering ChainageEquations (Variant C).
 * Example: 0+000 to 20+000 with backChainageM=14600, aheadChainageM=14450 produces:
 *   Zone 0: station [0, 14600] -> phys [0, 14600]
 *   Zone 1: station [14450, 20000] -> phys [14600, 20150]
 */
export function buildZones(pkg, equations = []) {
  const sortedEqs = [...equations].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  const zones = [];

  let currentStationStart = pkg.startChainageM;
  let currentPhysStart = 0;

  for (let i = 0; i < sortedEqs.length; i += 1) {
    const eq = sortedEqs[i];
    if (eq.backChainageM < currentStationStart) {
      throw new ValidationError(
        `Chainage equation #${i + 1} back chainage (${formatChainage(eq.backChainageM)}) precedes zone start (${formatChainage(currentStationStart)})`
      );
    }
    const zoneLen = eq.backChainageM - currentStationStart;
    zones.push({
      zoneIndex: i,
      stationStartM: currentStationStart,
      stationEndM: eq.backChainageM,
      physStartM: currentPhysStart,
      physEndM: currentPhysStart + zoneLen,
    });
    currentPhysStart += zoneLen;
    currentStationStart = eq.aheadChainageM;
  }

  if (pkg.endChainageM < currentStationStart) {
    throw new ValidationError(
      `Package end chainage (${formatChainage(pkg.endChainageM)}) precedes last zone start (${formatChainage(currentStationStart)})`
    );
  }

  const finalLen = pkg.endChainageM - currentStationStart;
  zones.push({
    zoneIndex: sortedEqs.length,
    stationStartM: currentStationStart,
    stationEndM: pkg.endChainageM,
    physStartM: currentPhysStart,
    physEndM: currentPhysStart + finalLen,
  });

  const totalPhysicalLengthM = currentPhysStart + finalLen;
  return { zones, totalPhysicalLengthM };
}

/**
 * Determine whether a station value appears in multiple zones (duplicate band from realignment).
 */
export function findCandidateZones(stationM, zones) {
  return zones.filter((z) => stationM >= z.stationStartM && stationM <= z.stationEndM);
}

/**
 * Convert station + optional zone index to canonical physical meters.
 */
export function stationToPhysical(stationM, zoneIndex, zones) {
  if (zoneIndex !== undefined && zoneIndex !== null) {
    const z = zones.find((item) => item.zoneIndex === zoneIndex);
    if (!z) {
      throw new ValidationError(`Alignment zone ${zoneIndex} does not exist on this package`);
    }
    if (stationM < z.stationStartM || stationM > z.stationEndM) {
      throw new ValidationError(
        `Chainage ${formatChainage(stationM)} is outside alignment zone Z${zoneIndex + 1} (${formatChainage(z.stationStartM)} to ${formatChainage(z.stationEndM)})`
      );
    }
    return {
      physM: z.physStartM + (stationM - z.stationStartM),
      zoneIndex: z.zoneIndex,
    };
  }

  const candidates = findCandidateZones(stationM, zones);
  if (candidates.length === 0) {
    throw new ValidationError(`Chainage ${formatChainage(stationM)} is outside package limits`);
  }
  if (candidates.length > 1) {
    throw new ValidationError(
      `Chainage ${formatChainage(stationM)} exists in multiple realignment zones (${candidates
        .map((c) => `Z${c.zoneIndex + 1}`)
        .join(', ')}). Please specify startZone/endZone explicitly.`
    );
  }

  const z = candidates[0];
  return {
    physM: z.physStartM + (stationM - z.stationStartM),
    zoneIndex: z.zoneIndex,
  };
}

/**
 * Resolve a start/end chainage pair (with optional zones) to canonical [physStartM, physEndM).
 */
export function resolveRangeToPhysical({ startChainage, endChainage, startZone, endZone }, pkg, equations = []) {
  const startM = parseChainage(startChainage);
  const endM = parseChainage(endChainage);
  const { zones, totalPhysicalLengthM } = buildZones(pkg, equations);

  const startResolved = stationToPhysical(startM, startZone, zones);
  const endResolved = stationToPhysical(endM, endZone, zones);

  if (endResolved.physM <= startResolved.physM) {
    throw new ValidationError(
      `End chainage (${formatChainage(endM)}) must be strictly ahead of start chainage (${formatChainage(startM)})`
    );
  }

  return {
    startChainageM: startM,
    endChainageM: endM,
    startZone: startResolved.zoneIndex,
    endZone: endResolved.zoneIndex,
    physStartM: startResolved.physM,
    physEndM: endResolved.physM,
    lengthM: endResolved.physM - startResolved.physM,
    zones,
    totalPhysicalLengthM,
  };
}

/**
 * Map a physical meter position back to { stationM, zoneIndex }.
 */
export function physicalToStation(physM, zones, preferEnd = false) {
  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    const isBoundary = physM === z.physEndM && i < zones.length - 1;
    if (isBoundary && !preferEnd) {
      continue;
    }
    if (physM >= z.physStartM && physM <= z.physEndM) {
      return {
        stationM: z.stationStartM + (physM - z.physStartM),
        zoneIndex: z.zoneIndex,
      };
    }
  }
  const last = zones[zones.length - 1];
  return {
    stationM: last.stationEndM,
    zoneIndex: last.zoneIndex,
  };
}

/**
 * Format a physical interval [physStartM, physEndM) as a readable chainage range.
 * Keeps standard formatting ("10+500 to 10+700") when unambiguous, and adds zone tags
 * only when realignment zones create ambiguity.
 */
export function formatPhysicalRange(physStartM, physEndM, zones = null) {
  if (!zones || zones.length <= 1) {
    return `${formatChainage(physStartM)} to ${formatChainage(physEndM)}`;
  }
  const s = physicalToStation(physStartM, zones, false);
  const e = physicalToStation(physEndM, zones, true);
  const sDup = findCandidateZones(s.stationM, zones).length > 1;
  const eDup = findCandidateZones(e.stationM, zones).length > 1;
  const sLabel = sDup ? `${formatChainage(s.stationM)} (Z${s.zoneIndex + 1})` : formatChainage(s.stationM);
  const eLabel = eDup ? `${formatChainage(e.stationM)} (Z${e.zoneIndex + 1})` : formatChainage(e.stationM);
  return `${sLabel} to ${eLabel}`;
}

/**
 * Merge overlapping or touching intervals: [{ start, end }] -> sorted disjoint [{ start, end }].
 */
export function mergeIntervals(intervals) {
  if (!intervals || intervals.length === 0) return [];
  const valid = intervals
    .map((iv) => ({ start: iv.start ?? iv.physStartM, end: iv.end ?? iv.physEndM }))
    .filter((iv) => iv.end > iv.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (valid.length === 0) return [];

  const merged = [{ ...valid[0] }];
  for (let i = 1; i < valid.length; i += 1) {
    const curr = valid[i];
    const last = merged[merged.length - 1];
    if (curr.start <= last.end) {
      last.end = Math.max(last.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Total length in meters of the union of intervals (overlaps counted once).
 */
export function unionLengthM(intervals) {
  const merged = mergeIntervals(intervals);
  return merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
}

/**
 * Return true if two half-open intervals [a.start, a.end) and [b.start, b.end) overlap.
 */
export function intervalsOverlap(a, b) {
  const aStart = a.start ?? a.physStartM;
  const aEnd = a.end ?? a.physEndM;
  const bStart = b.start ?? b.physStartM;
  const bEnd = b.end ?? b.physEndM;
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Subtract a list of subtractor intervals from a target interval [target.start, target.end).
 * Returns sorted uncovered intervals.
 */
export function subtractIntervals(target, subtractors) {
  const targetStart = target.start ?? target.physStartM;
  const targetEnd = target.end ?? target.physEndM;
  if (targetEnd <= targetStart) return [];

  const mergedSubs = mergeIntervals(subtractors);
  const gaps = [];
  let cursor = targetStart;

  for (const sub of mergedSubs) {
    if (sub.end <= cursor) continue;
    if (sub.start >= targetEnd) break;
    if (sub.start > cursor) {
      gaps.push({ start: cursor, end: Math.min(sub.start, targetEnd) });
    }
    cursor = Math.max(cursor, sub.end);
    if (cursor >= targetEnd) break;
  }

  if (cursor < targetEnd) {
    gaps.push({ start: cursor, end: targetEnd });
  }
  return gaps;
}

/**
 * Validate that lower layer covers the entire target interval.
 * Throws ValidationError naming the exact missing stretches if any.
 */
export function assertLowerLayerCoverage({
  targetRange,
  lowerLayer,
  lowerApprovedSegments,
  zones,
}) {
  if (!lowerLayer) return;

  const missing = subtractIntervals(targetRange, lowerApprovedSegments);
  if (missing.length > 0) {
    const stretches = missing
      .map((g) => formatPhysicalRange(g.start, g.end, zones))
      .join(', ');
    throw new ValidationError(
      `${lowerLayer.name} not approved on ${stretches}`,
      {
        reason: 'LOWER_LAYER_NOT_APPROVED',
        lowerLayerCode: lowerLayer.code,
        lowerLayerName: lowerLayer.name,
        missingStretches: missing.map((g) => ({
          physStartM: g.start,
          physEndM: g.end,
          label: formatPhysicalRange(g.start, g.end, zones),
        })),
      },
      'LOWER_LAYER_NOT_APPROVED'
    );
  }
}

/**
 * Variant A: Validate curing time has elapsed for every meter of the lower layer below targetRange.
 */
export function assertCuringTimeElapsed({
  targetRange,
  lowerLayer,
  lowerApprovedSegments,
  zones,
  now = new Date(),
}) {
  if (!lowerLayer || !lowerLayer.curingHours || lowerLayer.curingHours <= 0) return;

  const curingMs = lowerLayer.curingHours * 3600 * 1000;
  const nowMs = now.getTime();

  const curedSegments = [];
  const uncuredSegments = [];

  for (const seg of lowerApprovedSegments) {
    if (!intervalsOverlap(targetRange, seg)) continue;
    const readyAtMs = new Date(seg.approvedAt).getTime() + curingMs;
    if (nowMs >= readyAtMs) {
      curedSegments.push(seg);
    } else {
      uncuredSegments.push({ ...seg, readyAt: new Date(readyAtMs) });
    }
  }

  const uncuredGaps = subtractIntervals(targetRange, curedSegments);
  if (uncuredGaps.length > 0) {
    const stretches = uncuredGaps
      .map((g) => formatPhysicalRange(g.start, g.end, zones))
      .join(', ');
    const latestReadyAt = uncuredSegments.reduce(
      (max, s) => (s.readyAt > max ? s.readyAt : max),
      uncuredSegments[0]?.readyAt || now
    );
    throw new ValidationError(
      `Curing time (${lowerLayer.curingHours}h after ${lowerLayer.name}) not elapsed on ${stretches}. Ready at ${latestReadyAt.toISOString()}`,
      {
        reason: 'CURING_TIME_NOT_ELAPSED',
        curingHours: lowerLayer.curingHours,
        lowerLayerName: lowerLayer.name,
        readyAt: latestReadyAt.toISOString(),
        uncuredStretches: uncuredGaps.map((g) => ({
          physStartM: g.start,
          physEndM: g.end,
          label: formatPhysicalRange(g.start, g.end, zones),
        })),
      },
      'CURING_TIME_NOT_ELAPSED'
    );
  }
}

/**
 * Validate no overlap with open RFIs or active approved segments on the same layer.
 */
export function assertNoSameLayerOverlap({
  targetRange,
  sameLayerOpenRfis,
  sameLayerApprovedSegments,
  zones,
  excludeRfiId = null,
}) {
  for (const rfi of sameLayerOpenRfis) {
    if (excludeRfiId && rfi.id === excludeRfiId) continue;
    if (intervalsOverlap(targetRange, rfi)) {
      throw new ValidationError(
        `Overlaps with open RFI ${rfi.rfiNumber} (${rfi.status}) on ${formatPhysicalRange(
          rfi.physStartM,
          rfi.physEndM,
          zones
        )}`,
        {
          reason: 'OVERLAPPING_RFI',
          conflictingRfiNumber: rfi.rfiNumber,
          conflictingStatus: rfi.status,
        },
        'OVERLAPPING_RFI'
      );
    }
  }

  for (const seg of sameLayerApprovedSegments) {
    if (intervalsOverlap(targetRange, seg)) {
      throw new ValidationError(
        `Overlaps with already approved stretch on ${formatPhysicalRange(
          seg.physStartM,
          seg.physEndM,
          zones
        )}`,
        {
          reason: 'OVERLAPPING_APPROVED_STRETCH',
        },
        'OVERLAPPING_APPROVED_STRETCH'
      );
    }
  }
}

/**
 * Variant D: Enforce minimum RFI length (default 100m), except when filling an exact gap < minLengthM
 * bounded on BOTH sides by active approved stretches on the same layer (or when resubmitting a split revision).
 */
export function assertMinimumLength({
  targetRange,
  sameLayerApprovedSegments,
  minLengthM = 100,
  isRevision = false,
}) {
  const length = targetRange.end - targetRange.start;
  if (length >= minLengthM || isRevision) {
    return;
  }

  const mergedApproved = mergeIntervals(sameLayerApprovedSegments);
  const hasLeftAbutment = mergedApproved.some((iv) => iv.end === targetRange.start);
  const hasRightAbutment = mergedApproved.some((iv) => iv.start === targetRange.end);

  if (hasLeftAbutment && hasRightAbutment) {
    return;
  }

  throw new ValidationError(
    `RFI length (${length} m) is below the minimum ${minLengthM} m requirement, and does not fill a closed gap between two approved stretches`,
    {
      reason: 'BELOW_MINIMUM_LENGTH',
      lengthM: length,
      minLengthM,
    },
    'BELOW_MINIMUM_LENGTH'
  );
}

/**
 * Validate partial approval subranges against the parent RFI range.
 * Returns normalized approved intervals and rejected complement intervals.
 */
export function computePartialApprovalSplit(rfiRange, approvedSubRanges, zones) {
  if (!Array.isArray(approvedSubRanges) || approvedSubRanges.length === 0) {
    throw new ValidationError('At least one approved sub-range is required for partial approval');
  }

  const sorted = approvedSubRanges
    .map((r) => ({ start: r.physStartM, end: r.physEndM }))
    .sort((a, b) => a.start - b.start);

  for (const r of sorted) {
    if (r.end <= r.start) {
      throw new ValidationError('Each approved sub-range must have end chainage ahead of start chainage');
    }
    if (r.start < rfiRange.start || r.end > rfiRange.end) {
      throw new ValidationError(
        `Approved sub-range ${formatPhysicalRange(r.start, r.end, zones)} falls outside RFI bounds ${formatPhysicalRange(
          rfiRange.start,
          rfiRange.end,
          zones
        )}`
      );
    }
  }

  const mergedApproved = mergeIntervals(sorted);
  const rejectedIntervals = subtractIntervals(rfiRange, mergedApproved);

  if (rejectedIntervals.length === 0) {
    throw new ValidationError(
      'Approved sub-ranges cover the entire RFI. Use full APPROVAL instead of PARTIAL_APPROVAL.'
    );
  }

  return {
    approvedIntervals: mergedApproved,
    rejectedIntervals,
  };
}
