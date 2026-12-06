import { describe, expect, it } from 'vitest';
import {
  assertCuringTimeElapsed,
  assertLowerLayerCoverage,
  assertMinimumLength,
  assertNoSameLayerOverlap,
  buildZones,
  computePartialApprovalSplit,
  formatChainage,
  formatPhysicalRange,
  mergeIntervals,
  parseChainage,
  resolveRangeToPhysical,
  subtractIntervals,
  unionLengthM,
} from '../src/services/chainageService.js';

describe('Chainage parsing & formatting', () => {
  it('parses km+mmm format and formats back identically', () => {
    expect(parseChainage('0+000')).toBe(0);
    expect(parseChainage('10+500')).toBe(10500);
    expect(parseChainage('14+050')).toBe(14050);
    expect(formatChainage(10500)).toBe('10+500');
    expect(formatChainage(50)).toBe('0+050');
  });

  it('rejects malformed chainage strings', () => {
    expect(() => parseChainage('10+50')).toThrow();
    expect(() => parseChainage('-100')).toThrow();
  });
});

describe('Interval algebra, gaps, overlaps, and union km', () => {
  it('counts overlapping approved segments only once', () => {
    const intervals = [
      { physStartM: 10000, physEndM: 10500 },
      { physStartM: 10300, physEndM: 10800 },
      { physStartM: 11000, physEndM: 11200 },
    ];
    expect(mergeIntervals(intervals)).toEqual([
      { start: 10000, end: 10800 },
      { start: 11000, end: 11200 },
    ]);
    expect(unionLengthM(intervals)).toBe(1000);
  });

  it('computes exact uncovered gaps', () => {
    const gaps = subtractIntervals(
      { start: 10000, end: 11000 },
      [
        { physStartM: 10000, physEndM: 10500 },
        { physStartM: 10700, physEndM: 11000 },
      ]
    );
    expect(gaps).toEqual([{ start: 10500, end: 10700 }]);
  });

  it('throws descriptive error naming missing lower-layer stretch (Panel Scenario)', () => {
    expect(() =>
      assertLowerLayerCoverage({
        targetRange: { start: 10000, end: 11000 },
        lowerLayer: { code: 'GSB', name: 'GSB' },
        lowerApprovedSegments: [
          { physStartM: 10000, physEndM: 10500 },
          { physStartM: 10700, physEndM: 11000 },
        ],
        zones: [{ zoneIndex: 0, stationStartM: 0, stationEndM: 20000, physStartM: 0, physEndM: 20000 }],
      })
    ).toThrow('GSB not approved on 10+500 to 10+700');
  });

  it('rejects overlapping open or approved RFIs on same layer', () => {
    expect(() =>
      assertNoSameLayerOverlap({
        targetRange: { start: 10200, end: 10600 },
        sameLayerOpenRfis: [
          { id: '1', rfiNumber: 'PKG1/WMM/0001', status: 'SUBMITTED', physStartM: 10000, physEndM: 10400 },
        ],
        sameLayerApprovedSegments: [],
      })
    ).toThrow(/Overlaps with open RFI PKG1\/WMM\/0001/);

    expect(() =>
      assertNoSameLayerOverlap({
        targetRange: { start: 10200, end: 10600 },
        sameLayerOpenRfis: [],
        sameLayerApprovedSegments: [{ physStartM: 10500, physEndM: 10900 }],
      })
    ).toThrow(/Overlaps with already approved stretch/);
  });
});

describe('Partial approval splitting', () => {
  it('splits 10+000..10+500 when 10+000..10+300 is approved', () => {
    const split = computePartialApprovalSplit(
      { start: 10000, end: 10500 },
      [{ physStartM: 10000, physEndM: 10300 }]
    );
    expect(split.approvedIntervals).toEqual([{ start: 10000, end: 10300 }]);
    expect(split.rejectedIntervals).toEqual([{ start: 10300, end: 10500 }]);
  });

  it('splits middle approved stretch into two disjoint rejected ends', () => {
    const split = computePartialApprovalSplit(
      { start: 10000, end: 10500 },
      [{ physStartM: 10150, physEndM: 10350 }]
    );
    expect(split.approvedIntervals).toEqual([{ start: 10150, end: 10350 }]);
    expect(split.rejectedIntervals).toEqual([
      { start: 10000, end: 10150 },
      { start: 10350, end: 10500 },
    ]);
  });
});

describe('Variant A: Curing time', () => {
  it('blocks upper layer until curing hours elapse on every lower meter', () => {
    const now = new Date('2026-11-30T12:00:00Z');
    const thirtyHoursAgo = new Date(now.getTime() - 30 * 3600 * 1000);
    const fiveHoursAgo = new Date(now.getTime() - 5 * 3600 * 1000);

    expect(() =>
      assertCuringTimeElapsed({
        targetRange: { start: 10000, end: 10500 },
        lowerLayer: { name: 'GSB', curingHours: 24 },
        lowerApprovedSegments: [
          { physStartM: 10000, physEndM: 10300, approvedAt: thirtyHoursAgo },
          { physStartM: 10300, physEndM: 10500, approvedAt: fiveHoursAgo },
        ],
        now,
      })
    ).toThrow(/Curing time \(24h after GSB\) not elapsed on 10\+300 to 10\+500/);

    // Once 25 hours have passed for both, it succeeds
    const later = new Date(fiveHoursAgo.getTime() + 25 * 3600 * 1000);
    expect(() =>
      assertCuringTimeElapsed({
        targetRange: { start: 10000, end: 10500 },
        lowerLayer: { name: 'GSB', curingHours: 24 },
        lowerApprovedSegments: [
          { physStartM: 10000, physEndM: 10300, approvedAt: thirtyHoursAgo },
          { physStartM: 10300, physEndM: 10500, approvedAt: fiveHoursAgo },
        ],
        now: later,
      })
    ).not.toThrow();
  });
});

describe('Variant C: Realignment chainage equations', () => {
  const pkg = { startChainageM: 0, endChainageM: 20000 };
  const equations = [{ sequenceOrder: 1, backChainageM: 14600, aheadChainageM: 14450 }];

  it('computes correct physical corridor length (20,150 m)', () => {
    const { zones, totalPhysicalLengthM } = buildZones(pkg, equations);
    expect(totalPhysicalLengthM).toBe(20150);
    expect(zones).toHaveLength(2);
    expect(zones[0]).toMatchObject({ stationStartM: 0, stationEndM: 14600, physStartM: 0, physEndM: 14600 });
    expect(zones[1]).toMatchObject({ stationStartM: 14450, stationEndM: 20000, physStartM: 14600, physEndM: 20150 });
  });

  it('computes accurate physical length for an RFI spanning across the jump (14+400 to 14+700 = 450m)', () => {
    const res = resolveRangeToPhysical(
      { startChainage: '14+400', endChainage: '14+700' },
      pkg,
      equations
    );
    expect(res.physStartM).toBe(14400);
    expect(res.physEndM).toBe(14850);
    expect(res.lengthM).toBe(450);
  });

  it('keeps duplicate band 14+450..14+600 disjoint between Zone 0 and Zone 1', () => {
    const z0 = resolveRangeToPhysical(
      { startChainage: '14+450', endChainage: '14+600', startZone: 0, endZone: 0 },
      pkg,
      equations
    );
    const z1 = resolveRangeToPhysical(
      { startChainage: '14+450', endChainage: '14+600', startZone: 1, endZone: 1 },
      pkg,
      equations
    );
    expect(z0.physStartM).toBe(14450);
    expect(z0.physEndM).toBe(14600);
    expect(z1.physStartM).toBe(14600);
    expect(z1.physEndM).toBe(14750);
    expect(formatPhysicalRange(z1.physStartM, z1.physEndM, z1.zones)).toContain('(Z2)');
  });
});

describe('Variant D: Minimum length with gap exception', () => {
  it('rejects <100m normally, allows filling an exact <100m gap between two approved stretches', () => {
    const approved = [
      { physStartM: 10000, physEndM: 10500 },
      { physStartM: 10560, physEndM: 11000 },
    ];

    // 60m not filling a gap -> rejected
    expect(() =>
      assertMinimumLength({
        targetRange: { start: 11000, end: 11060 },
        sameLayerApprovedSegments: approved,
        minLengthM: 100,
      })
    ).toThrow(/below the minimum 100 m requirement/);

    // 60m filling exact gap 10+500..10+560 -> allowed
    expect(() =>
      assertMinimumLength({
        targetRange: { start: 10500, end: 10560 },
        sameLayerApprovedSegments: approved,
        minLengthM: 100,
      })
    ).not.toThrow();
  });
});
