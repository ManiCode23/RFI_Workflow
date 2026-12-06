import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { ForbiddenError, UnauthorizedError } from '../lib/errors.js';

export const SAFE_USER_SELECT = {
  id: true,
  email: true,
  name: true,
  role: true,
  approvalStatus: true,
  isActive: true,
  approvedAt: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
};

export function signAuthToken(user) {
  if (!env.jwtSecret) {
    throw new Error('JWT_SECRET environment variable is not configured');
  }
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn }
  );
}

export async function requireAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;

    if (!token) {
      throw new UnauthorizedError('Authentication token is required (Authorization: Bearer <token>)');
    }

    if (!env.jwtSecret) {
      throw new Error('JWT_SECRET environment variable is not configured');
    }

    let payload;
    try {
      payload = jwt.verify(token, env.jwtSecret);
    } catch {
      throw new UnauthorizedError('Invalid or expired authentication token');
    }

    const user = await prisma.user.findUnique({
      where: { id: String(payload.sub) },
      select: SAFE_USER_SELECT,
    });

    if (!user) {
      throw new UnauthorizedError('User associated with token no longer exists');
    }
    if (user.approvalStatus === 'PENDING_APPROVAL') {
      throw new ForbiddenError('Your contractor registration is pending Admin approval');
    }
    if (user.approvalStatus === 'REJECTED') {
      throw new ForbiddenError('Your registration was rejected by an Administrator');
    }
    if (!user.isActive) {
      throw new ForbiddenError('Your user account is inactive');
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}
