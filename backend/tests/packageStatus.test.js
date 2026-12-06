import { describe, expect, it } from 'vitest';
import { computePackageSummaryMetrics } from '../src/services/packageAccessService.js';

describe('Package status derivation from actual state and progress', () => {
  const layers = [
    { id: 'l1', code: 'EMB', name: 'Embankment', sequenceOrder: 1, colorHex: '#78716c' },
    { id: 'l2', code: 'SUB', name: 'Subgrade', sequenceOrder: 2, colorHex: '#ca8a04' },
  ];

  it('returns NOT_STARTED when no RFIs or approved segments exist', () => {
    const pkg = { totalPhysicalLengthM: 1000, isOnHold: false };
    const res = computePackageSummaryMetrics(pkg, layers, [], 0);
    expect(res.status).toBe('NOT_STARTED');
    expect(res.statusLabel).toBe('Not Started');
    expect(res.overallPercent).toBe(0);
  });

  it('returns IN_PROGRESS when RFIs or partial approvals exist', () => {
    const pkg = { totalPhysicalLengthM: 1000, isOnHold: false };
    const res = computePackageSummaryMetrics(
      pkg,
      layers,
      [{ layerId: 'l1', physStartM: 0, physEndM: 500 }],
      1
    );
    expect(res.status).toBe('IN_PROGRESS');
    expect(res.statusLabel).toBe('In Progress');
    expect(res.overallPercent).toBe(25);
  });

  it('returns ON_HOLD when isOnHold is true regardless of progress', () => {
    const pkg = { totalPhysicalLengthM: 1000, isOnHold: true };
    const res = computePackageSummaryMetrics(
      pkg,
      layers,
      [
        { layerId: 'l1', physStartM: 0, physEndM: 1000 },
        { layerId: 'l2', physStartM: 0, physEndM: 1000 },
      ],
      2
    );
    expect(res.status).toBe('ON_HOLD');
    expect(res.statusLabel).toBe('On Hold');
  });

  it('returns COMPLETED when all layers reach 100% approved coverage', () => {
    const pkg = { totalPhysicalLengthM: 1000, isOnHold: false };
    const res = computePackageSummaryMetrics(
      pkg,
      layers,
      [
        { layerId: 'l1', physStartM: 0, physEndM: 1000 },
        { layerId: 'l2', physStartM: 0, physEndM: 1000 },
      ],
      2
    );
    expect(res.status).toBe('COMPLETED');
    expect(res.statusLabel).toBe('Completed');
    expect(res.overallPercent).toBe(100);
  });
});
