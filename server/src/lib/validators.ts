import { z } from 'zod';

// ---- Auth Request Schemas ----

export const signupSchema = z.object({
  email: z.string().email('Invalid email address').max(255),
  password: z.string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password too long')
    .refine(pw => /[a-zA-Z]/.test(pw), 'Password must contain at least one letter')
    .refine(pw => /[\d\W]/.test(pw), 'Password must contain at least one number or symbol'),
  name: z.string().min(1).max(100).optional(),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/, 'Username can only contain letters, numbers, hyphens, and underscores').optional(),
  captchaToken: z.string().min(1).optional(),
});

export const signinSchema = z.object({
  email: z.string().email('Invalid email address').max(255),
  password: z.string().min(1, 'Password is required').max(128),
  rememberMe: z.boolean().optional().default(false),
  captchaToken: z.string().min(1).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address').max(255),
});

export const verifyOtpSchema = z.object({
  email: z.string().email().max(255),
  otp: z.string().length(6, 'OTP must be 6 digits').regex(/^\d{6}$/, 'OTP must be numeric'),
  purpose: z.enum(['LOGIN_RECOVERY', 'PASSWORD_RESET', 'EMAIL_VERIFY']),
});

export const resetPasswordSchema = z.object({
  email: z.string().email().max(255),
  otp: z.string().length(6).regex(/^\d{6}$/),
  newPassword: z.string()
    .min(10, 'Password must be at least 10 characters')
    .max(128)
    .refine(pw => /[a-zA-Z]/.test(pw), 'Must contain a letter')
    .refine(pw => /[\d\W]/.test(pw), 'Must contain a number or symbol'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string()
    .min(10)
    .max(128)
    .refine(pw => /[a-zA-Z]/.test(pw), 'Must contain a letter')
    .refine(pw => /[\d\W]/.test(pw), 'Must contain a number or symbol'),
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(1),
  captchaToken: z.string().min(1).optional(),
});

// ---- Profile Schemas ----

export const updateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  locale: z.enum(['en', 'hi', 'es', 'zh-CN', 'de']).optional(),
  themeMode: z.enum(['light', 'dark', 'system']).optional(),
});

// ---- Capsule Schemas ----

export const createCapsuleSchema = z.object({
  title: z.string().max(200).optional(),
  language: z.enum(['en', 'hi', 'es', 'zh-CN', 'de']).optional().default('en'),
});

// ---- Validation Helper ----

export function validate<T>(schema: z.ZodSchema<T>, data: unknown): { success: true; data: T } | { success: false; errors: string[] } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return {
    success: false,
    errors: result.error.errors.map(e => e.message),
  };
}
