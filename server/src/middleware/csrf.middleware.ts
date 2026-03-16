import type { Request, Response, NextFunction } from 'express';
import { generateCsrfToken, verifyCsrfToken } from '../lib/security.js';

const CSRF_COOKIE = 'pppm_csrf';
const CSRF_HEADER = 'x-csrf-token';

/**
 * CSRF middleware using double-submit cookie pattern.
 * - On GET requests: sets a CSRF token cookie
 * - On state-changing requests (POST/PUT/PATCH/DELETE): validates the header matches the cookie
 * - Also validates Origin/Referer header against allowed origins
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const allowedOrigins = [
    process.env.FRONTEND_URL || 'http://localhost:5173',
  ];

  // For GET/HEAD/OPTIONS — set CSRF cookie and continue
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    if (!req.cookies[CSRF_COOKIE]) {
      const token = generateCsrfToken();
      res.cookie(CSRF_COOKIE, token, {
        httpOnly: false, // JavaScript needs to read this
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 24 * 60 * 60 * 1000, // 24h
        path: '/',
      });
    }
    return next();
  }

  // For state-changing methods — validate CSRF
  // 1. Origin check
  const origin = req.headers.origin || req.headers.referer;
  if (origin) {
    const originUrl = new URL(origin);
    const originBase = `${originUrl.protocol}//${originUrl.host}`;
    if (!allowedOrigins.includes(originBase)) {
      res.status(403).json({ success: false, message: 'Invalid origin' });
      return;
    }
  }

  // 2. Double-submit cookie check
  const cookieToken = req.cookies[CSRF_COOKIE];
  const headerToken = req.headers[CSRF_HEADER] as string;

  if (!cookieToken || !headerToken) {
    res.status(403).json({ success: false, message: 'CSRF token missing' });
    return;
  }

  if (!verifyCsrfToken(headerToken, cookieToken)) {
    res.status(403).json({ success: false, message: 'CSRF token mismatch' });
    return;
  }

  next();
}
