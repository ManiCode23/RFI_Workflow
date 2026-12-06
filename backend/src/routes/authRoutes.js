import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma.js';
import { SAFE_USER_SELECT, requireAuth, signAuthToken } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema } from '../validators/schemas.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../lib/errors.js';

const router = Router();

router.post('/login', validateBody(loginSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedError('Invalid email or password');
    }

    const valid = await bcrypt.compare(req.body.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.approvalStatus === 'PENDING_APPROVAL') {
      throw new ForbiddenError(
        'Your contractor registration is pending Admin approval. Please wait for an Administrator to approve your account.'
      );
    }

    if (user.approvalStatus === 'REJECTED') {
      throw new ForbiddenError(
        user.rejectionReason
          ? `Your registration was rejected: ${user.rejectionReason}`
          : 'Your registration was rejected by an Administrator.'
      );
    }

    if (!user.isActive) {
      throw new ForbiddenError('Your user account is inactive. Contact an Administrator.');
    }

    const token = signAuthToken(user);
    const { passwordHash: _removed, ...safeUser } = user;

    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

router.post('/register', validateBody(registerSchema), async (req, res, next) => {
  try {
    const email = req.body.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(req.body.password, 10);
    const user = await prisma.user.create({
      data: {
        email,
        name: req.body.name.trim(),
        passwordHash,
        role: 'CONTRACTOR',
        approvalStatus: 'PENDING_APPROVAL',
        isActive: false,
      },
      select: SAFE_USER_SELECT,
    });

    res.status(201).json({
      pendingApproval: true,
      message:
        'Registration submitted with PENDING_APPROVAL status. An Administrator must approve your account before you can sign in.',
      user,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user, authMode: 'jwt' });
});

export default router;
