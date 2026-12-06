import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  buildZones,
  physicalToStation,
  resolveRangeToPhysical,
  unionLengthM,
} from '../src/services/chainageService.js';
import { decideRfiSchema, createRfiSchema } from '../src/validators/schemas.js';

describe('Express App & Validation Schemas', () => {
  it('initializes Express app without errors', () => {
    const app = createApp();
    expect(app).toBeDefined();
  });

  it('validates createRfiSchema chainage formats and rejects malformed inputs', () => {
    const valid = createRfiSchema.safeParse({
      packageId: '11111111-1111-4111-8111-111111111111',
      layerId: '22222222-2222-4222-8222-222222222222',
      startChainage: '10+000',
      endChainage: '10+500',
      submitNow: true,
    });
    expect(valid.success).toBe(true);

    const invalid = createRfiSchema.safeParse({
      packageId: '11111111-1111-4111-8111-111111111111',
      layerId: '22222222-2222-4222-8222-222222222222',
      startChainage: '10+50',
      endChainage: '10+500',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates partial approval decision payload structure', () => {
    const ok = decideRfiSchema.safeParse({
      version: 1,
      decision: 'PARTLY_APPROVE',
      approvedRanges: [{ startChainage: '10+000', endChainage: '10+300' }],
    });
    expect(ok.success).toBe(true);
  });

  it('maps realignment physical positions back to correct station and zone', () => {
    const pkg = { startChainageM: 0, endChainageM: 20000 };
    const equations = [{ sequenceOrder: 1, backChainageM: 14600, aheadChainageM: 14450 }];
    const { zones } = buildZones(pkg, equations);

    // 14+600 in Z1 maps to 14600; 14+450 in Z2 maps to 14600; 14+700 in Z2 maps to 14850
    const endOfZ1 = physicalToStation(14600, zones, true);
    expect(endOfZ1).toEqual({ stationM: 14600, zoneIndex: 0 });

    const startOfZ2 = physicalToStation(14600, zones, false);
    expect(startOfZ2).toEqual({ stationM: 14450, zoneIndex: 1 });

    const r1 = resolveRangeToPhysical({ startChainage: '14+000', endChainage: '14+600', startZone: 0, endZone: 0 }, pkg, equations);
    const r2 = resolveRangeToPhysical({ startChainage: '14+450', endChainage: '15+000', startZone: 1, endZone: 1 }, pkg, equations);
    expect(unionLengthM([r1, r2])).toBe(600 + 550);
  });
});
