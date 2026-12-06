import { z } from 'zod';

const chainageValue = z.union([
  z.string().regex(/^\d+\+\d{3}$|^\d+$/, 'Chainage must look like 12+500 or integer meters'),
  z.number().int().nonnegative(),
]);

export const createRfiSchema = z.object({
  packageId: z.string().uuid(),
  layerId: z.string().uuid(),
  startChainage: chainageValue,
  endChainage: chainageValue,
  startZone: z.number().int().nonnegative().optional().nullable(),
  endZone: z.number().int().nonnegative().optional().nullable(),
  workDescription: z.string().max(2000).optional().nullable(),
  submitNow: z.boolean().optional().default(false),
});

export const updateDraftRfiSchema = z.object({
  version: z.number().int().positive(),
  startChainage: chainageValue.optional(),
  endChainage: chainageValue.optional(),
  startZone: z.number().int().nonnegative().optional().nullable(),
  endZone: z.number().int().nonnegative().optional().nullable(),
  workDescription: z.string().max(2000).optional().nullable(),
});

export const versionedActionSchema = z.object({
  version: z.number().int().positive(),
});

export const reviseRfiSchema = z.object({
  startChainage: chainageValue.optional(),
  endChainage: chainageValue.optional(),
  startZone: z.number().int().nonnegative().optional().nullable(),
  endZone: z.number().int().nonnegative().optional().nullable(),
  workDescription: z.string().max(2000).optional().nullable(),
  correctiveActionNotes: z.string().max(1000).optional().nullable(),
  submitNow: z.boolean().optional().default(false),
});

export const scheduleRfiSchema = z.object({
  version: z.number().int().positive(),
  scheduledFor: z.string().datetime().optional(),
});

export const inspectRfiSchema = z.object({
  version: z.number().int().positive(),
  inspectionNotes: z.string().min(3, 'Inspection notes are required').max(2000),
});

export const decideRfiSchema = z.object({
  version: z.number().int().positive(),
  decision: z.enum(['APPROVE', 'REJECT', 'PARTLY_APPROVE', 'APPROVED', 'REJECTED', 'PARTLY_APPROVED']),
  remarks: z.string().max(2000).optional().nullable(),
  rejectionReason: z.string().max(2000).optional().nullable(),
  approvedRanges: z
    .array(
      z.object({
        startChainage: chainageValue,
        endChainage: chainageValue,
        startZone: z.number().int().nonnegative().optional().nullable(),
        endZone: z.number().int().nonnegative().optional().nullable(),
      })
    )
    .optional(),
});

export const revokeRfiSchema = z.object({
  version: z.number().int().positive(),
  reason: z.string().min(3, 'Revocation reason is required').max(2000),
  startChainage: chainageValue.optional(),
  endChainage: chainageValue.optional(),
  startZone: z.number().int().nonnegative().optional().nullable(),
  endZone: z.number().int().nonnegative().optional().nullable(),
});

export const createPackageSchema = z.object({
  code: z.string().min(2).max(20).regex(/^[A-Z0-9_-]+$/i),
  name: z.string().min(2).max(120),
  pmEmail: z.string().email('Valid Project Manager email is required'),
  startChainage: chainageValue.optional().default('0+000'),
  endChainage: chainageValue.optional().default('20+000'),
  chainageEquations: z
    .array(
      z.object({
        backChainage: chainageValue,
        aheadChainage: chainageValue,
        description: z.string().max(255).optional(),
      })
    )
    .optional()
    .default([]),
});

export const updatePackageStatusSchema = z.object({
  isOnHold: z.boolean(),
  reason: z.string().max(500).optional(),
});

export const assignTeamMemberSchema = z.object({
  email: z.string().email('Valid registered email address is required'),
  reason: z.string().max(500).optional(),
});

export const updateTeamMemberSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().max(500).optional(),
});

export const rejectRegistrationSchema = z.object({
  reason: z.string().max(500).optional(),
});

export const updateLayerConfigSchema = z.object({
  layers: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        code: z.string().min(2).max(20),
        name: z.string().min(2).max(60),
        sequenceOrder: z.number().int().positive(),
        curingHours: z.number().int().nonnegative().default(0),
        minLengthM: z.number().int().positive().default(100),
        colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default('#3b82f6'),
      })
    )
    .min(1),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'Password is required'),
});

export const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  role: z.enum(['CONTRACTOR', 'ENGINEER', 'PROJECT_MANAGER', 'ADMIN']),
  password: z.string().min(6).max(128).optional(),
});

export const updateUserSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  role: z.enum(['CONTRACTOR', 'ENGINEER', 'PROJECT_MANAGER', 'ADMIN']).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).max(128).optional(),
});

export const importMonthlyPlanSchema = z.object({
  packageId: z.string().uuid(),
  entries: z
    .array(
      z.object({
        layerId: z.string().uuid().optional(),
        layerCode: z.string().optional(),
        month: z.string().regex(/^\d{4}-\d{2}/, 'Month must start with YYYY-MM'),
        plannedKm: z.number().nonnegative(),
      })
    )
    .min(1),
});
