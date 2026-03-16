import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const BCRYPT_ROUNDS = 12;

// ---- Password Hashing ----
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// ---- OTP Generation & Verification ----
export function generateOtp(): string {
  // Cryptographically secure 6-digit OTP
  return crypto.randomInt(100_000, 999_999).toString();
}

export function hashOtp(otp: string): string {
  return crypto.createHash('sha256').update(otp).digest('hex');
}

export function verifyOtpHash(otp: string, hash: string): boolean {
  const otpHash = hashOtp(otp);
  // Constant-time comparison to prevent timing attacks
  return crypto.timingSafeEqual(Buffer.from(otpHash, 'hex'), Buffer.from(hash, 'hex'));
}

// ---- IP Hashing (privacy-safe) ----
export function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip + (process.env.JWT_SECRET || '')).digest('hex').slice(0, 32);
}

// ---- CSRF Token ----
export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function verifyCsrfToken(token: string, expected: string): boolean {
  if (!token || !expected) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

// ---- Timing Jitter (anti-enumeration) ----
export async function timingJitter(minMs = 80, maxMs = 250): Promise<void> {
  const delay = crypto.randomInt(minMs, maxMs);
  return new Promise(resolve => setTimeout(resolve, delay));
}

// ---- Password Policy ----
export function validatePasswordPolicy(password: string): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (password.length < 10) errors.push('Password must be at least 10 characters');
  if (!/[a-zA-Z]/.test(password)) errors.push('Password must contain at least one letter');
  if (!/[\d\W]/.test(password)) errors.push('Password must contain at least one number or symbol');
  return { valid: errors.length === 0, errors };
}

// ---- PII Sanitization for Logs ----
export function sanitizeForLogging(data: Record<string, unknown>): Record<string, unknown> {
  const sensitiveKeys = ['password', 'passwordHash', 'refreshToken', 'accessToken', 'token', 'otp', 'secret', 'twoFaSecret'];
  const sanitized = { ...data };
  for (const key of sensitiveKeys) {
    if (key in sanitized) sanitized[key] = '[REDACTED]';
  }
  if (typeof sanitized.email === 'string') {
    const [local, domain] = sanitized.email.split('@');
    sanitized.email = `${local?.[0]}***@${domain}`;
  }
  return sanitized;
}
