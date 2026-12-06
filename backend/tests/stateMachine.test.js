import { describe, expect, it } from 'vitest';
import {
  RFI_STATUS,
  ROLES,
  assertTransitionAllowed,
} from '../src/services/stateMachineService.js';

describe('RFI Server State Machine & Role Authorization', () => {
  it('allows valid transitions exclusively for the authorized role', () => {
    expect(() => assertTransitionAllowed(RFI_STATUS.DRAFT, RFI_STATUS.SUBMITTED, ROLES.CONTRACTOR)).not.toThrow();
    expect(() => assertTransitionAllowed(RFI_STATUS.SUBMITTED, RFI_STATUS.SCHEDULED, ROLES.ENGINEER)).not.toThrow();
    expect(() => assertTransitionAllowed(RFI_STATUS.SCHEDULED, RFI_STATUS.INSPECTED, ROLES.ENGINEER)).not.toThrow();
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.APPROVED, ROLES.ENGINEER)).not.toThrow();
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.REJECTED, ROLES.ENGINEER)).not.toThrow();
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.PARTLY_APPROVED, ROLES.ENGINEER)).not.toThrow();
  });

  it('rejects skipping states or reversing terminal states', () => {
    expect(() => assertTransitionAllowed(RFI_STATUS.DRAFT, RFI_STATUS.APPROVED, ROLES.ENGINEER)).toThrow(
      /Invalid status transition/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.SUBMITTED, RFI_STATUS.INSPECTED, ROLES.ENGINEER)).toThrow(
      /Invalid status transition/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.SUBMITTED, RFI_STATUS.APPROVED, ROLES.ENGINEER)).toThrow(
      /Invalid status transition/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.REJECTED, RFI_STATUS.SUBMITTED, ROLES.CONTRACTOR)).toThrow(
      /Invalid status transition/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.APPROVED, RFI_STATUS.REJECTED, ROLES.ENGINEER)).toThrow(
      /Invalid status transition/
    );
  });

  it('rejects valid transitions attempted by the wrong role', () => {
    expect(() => assertTransitionAllowed(RFI_STATUS.DRAFT, RFI_STATUS.SUBMITTED, ROLES.ENGINEER)).toThrow(
      /not permitted/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.SUBMITTED, RFI_STATUS.SCHEDULED, ROLES.CONTRACTOR)).toThrow(
      /not permitted/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.APPROVED, ROLES.CONTRACTOR)).toThrow(
      /not permitted/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.APPROVED, ROLES.PROJECT_MANAGER)).toThrow(
      /not permitted/
    );
    expect(() => assertTransitionAllowed(RFI_STATUS.INSPECTED, RFI_STATUS.APPROVED, ROLES.ADMIN)).toThrow(
      /not permitted/
    );
  });
});
