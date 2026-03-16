import jwt from 'jsonwebtoken';
import crypto from 'crypto';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me';

const ACCESS_TOKEN_EXPIRY = '15m';
const REFRESH_TOKEN_EXPIRY_DEFAULT = '7d';
const REFRESH_TOKEN_EXPIRY_REMEMBER = '30d';

export interface AccessTokenPayload {
  userId: string;
  email?: string;
  isGuest: boolean;
}

export interface RefreshTokenPayload {
  userId: string;
  sessionId: string;
  familyId: string;
}

// ---- Access Token ----
export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRY, algorithm: 'HS256' });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AccessTokenPayload;
}

// ---- Refresh Token ----
export function signRefreshToken(payload: RefreshTokenPayload, rememberMe = false): string {
  const expiresIn = rememberMe ? REFRESH_TOKEN_EXPIRY_REMEMBER : REFRESH_TOKEN_EXPIRY_DEFAULT;
  return jwt.sign(payload, JWT_REFRESH_SECRET, { expiresIn, algorithm: 'HS256' });
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return jwt.verify(token, JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as RefreshTokenPayload;
}

// ---- Token Hashing (for DB storage) ----
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// ---- Token Family ID (for rotation detection) ----
export function generateTokenFamilyId(): string {
  return crypto.randomUUID();
}

// ---- Refresh Token Expiry Calculation ----
export function getRefreshTokenExpiry(rememberMe = false): Date {
  const now = new Date();
  const days = rememberMe ? 30 : 7;
  now.setDate(now.getDate() + days);
  return now;
}
