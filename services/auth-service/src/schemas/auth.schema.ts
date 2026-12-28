import { z } from 'zod';

const email = z.string().email().max(254);
const code = z.string().regex(/^\d{6}$/, 'must be 6 digits');
// bcrypt ignores everything after 72 bytes
const newPassword = z
  .string()
  .min(8)
  .refine((value) => Buffer.byteLength(value) <= 72, 'must be at most 72 bytes');

// There is deliberately no `role`: administrators are created with `npm run create-admin`.
export const registerSchema = z.object({
  body: z.object({ email, password: newPassword, name: z.string().trim().max(100).optional() }),
});

export const loginSchema = z.object({ body: z.object({ email, password: z.string().max(200) }) });

export const verifyEmailSchema = z.object({ body: z.object({ email, code }) });

export const resendVerificationSchema = z.object({ body: z.object({ email }) });

export const forgotPasswordSchema = z.object({ body: z.object({ email }) });

export const resetPasswordSchema = z.object({ body: z.object({ email, code, newPassword }) });

export const oauthExchangeSchema = z.object({ body: z.object({ code: z.string().min(20).max(100) }) });

export const listUsersSchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    role: z.enum(['USER', 'ADMIN']).optional(),
    isVerified: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
  }),
});

export const refreshTokenSchema = z.object({ body: z.object({ refreshToken: z.string().min(20).max(200) }) });
