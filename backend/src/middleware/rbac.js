import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';

export function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          `Access denied for role ${req.user.role}. Required: ${allowedRoles.join(' or ')}`
        )
      );
    }
    return next();
  };
}
