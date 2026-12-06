import { BadRequestError, ForbiddenError } from '../lib/errors.js';

export const ROLES = {
  CONTRACTOR: 'CONTRACTOR',
  ENGINEER: 'ENGINEER',
  PROJECT_MANAGER: 'PROJECT_MANAGER',
  ADMIN: 'ADMIN',
};

export const RFI_STATUS = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
  SCHEDULED: 'SCHEDULED',
  INSPECTED: 'INSPECTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PARTLY_APPROVED: 'PARTLY_APPROVED',
};

export const OPEN_RFI_STATUSES = [
  RFI_STATUS.DRAFT,
  RFI_STATUS.SUBMITTED,
  RFI_STATUS.SCHEDULED,
  RFI_STATUS.INSPECTED,
];

/**
 * Authoritative state transition table.
 * Key = `${fromStatus}->${toStatus}` -> allowedRoles
 */
export const TRANSITION_RULES = {
  [`${RFI_STATUS.DRAFT}->${RFI_STATUS.SUBMITTED}`]: [ROLES.CONTRACTOR],
  [`${RFI_STATUS.SUBMITTED}->${RFI_STATUS.SCHEDULED}`]: [ROLES.ENGINEER],
  [`${RFI_STATUS.SCHEDULED}->${RFI_STATUS.INSPECTED}`]: [ROLES.ENGINEER],
  [`${RFI_STATUS.INSPECTED}->${RFI_STATUS.APPROVED}`]: [ROLES.ENGINEER],
  [`${RFI_STATUS.INSPECTED}->${RFI_STATUS.REJECTED}`]: [ROLES.ENGINEER],
  [`${RFI_STATUS.INSPECTED}->${RFI_STATUS.PARTLY_APPROVED}`]: [ROLES.ENGINEER],
};

/**
 * Enforce strict server-side state machine transition and role authorization.
 */
export function assertTransitionAllowed(fromStatus, toStatus, actorRole) {
  const key = `${fromStatus}->${toStatus}`;
  const allowedRoles = TRANSITION_RULES[key];

  if (!allowedRoles) {
    const validNext = Object.keys(TRANSITION_RULES)
      .filter((k) => k.startsWith(`${fromStatus}->`))
      .map((k) => k.split('->')[1]);
    throw new BadRequestError(
      `Invalid status transition from ${fromStatus} to ${toStatus}. Allowed next states from ${fromStatus}: ${
        validNext.length ? validNext.join(', ') : 'NONE (terminal state)'
      }`,
      {
        reason: 'INVALID_STATE_TRANSITION',
        fromStatus,
        toStatus,
        allowedNextStates: validNext,
      },
      'INVALID_STATE_TRANSITION'
    );
  }

  if (!allowedRoles.includes(actorRole)) {
    throw new ForbiddenError(
      `Role ${actorRole} is not permitted to transition RFI from ${fromStatus} to ${toStatus}. Required role: ${allowedRoles.join(
        ' or '
      )}`
    );
  }
}
