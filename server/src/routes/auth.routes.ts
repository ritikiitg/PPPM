import { Router, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import * as authService from '../services/auth.service.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  validate,
  signupSchema,
  signinSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  googleAuthSchema,
} from '../lib/validators.js';
import { verifyCaptchaToken } from '../services/captcha.service.js';

const router = Router();

// Strict rate limits for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 15,
  message: { success: false, message: 'Too many auth attempts. Try again in 15 minutes.' },
});

// Cookie options for refresh token
function refreshCookieOptions(rememberMe = false) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict' as const,
    maxAge: rememberMe ? 30 * 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  };
}

// ---- POST /signup ----
router.post('/signup', authLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = validate(signupSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0], errors: parsed.errors });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    await verifyCaptchaToken(parsed.data.captchaToken, ip, 'signup');
    const result = await authService.registerWithEmail(parsed.data.email, parsed.data.password, parsed.data.name, parsed.data.username, ip);

    res.cookie('pppm_refresh_token', result.refreshToken, refreshCookieOptions(false));
    res.status(201).json({
      success: true,
      data: { user: result.user, accessToken: result.accessToken },
    });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Registration failed' });
  }
});

// ---- POST /signin ----
router.post('/signin', authLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = validate(signinSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0], errors: parsed.errors });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    await verifyCaptchaToken(parsed.data.captchaToken, ip, 'signin');
    const deviceName = req.headers['user-agent']?.slice(0, 100);
    const result = await authService.loginWithEmail(parsed.data.email, parsed.data.password, parsed.data.rememberMe, ip, deviceName);

    res.cookie('pppm_refresh_token', result.refreshToken, refreshCookieOptions(parsed.data.rememberMe));
    res.json({
      success: true,
      data: { user: result.user, accessToken: result.accessToken },
    });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Login failed' });
  }
});

// ---- POST /guest ----
router.post('/guest', async (req: Request, res: Response) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    await verifyCaptchaToken(req.body?.captchaToken, ip, 'guest');
    const result = await authService.loginAsGuest(ip);

    res.cookie('pppm_refresh_token', result.refreshToken, refreshCookieOptions(false));
    res.json({
      success: true,
      data: { user: result.user, accessToken: result.accessToken },
    });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Guest login failed' });
  }
});

// ---- POST /google ----
router.post('/google', authLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = validate(googleAuthSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0], errors: parsed.errors });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    await verifyCaptchaToken(parsed.data.captchaToken, ip, 'google_signin');
    const deviceName = req.headers['user-agent']?.slice(0, 100);
    const result = await authService.loginWithGoogle(parsed.data.idToken, ip, deviceName);

    res.cookie('pppm_refresh_token', result.refreshToken, refreshCookieOptions(false));
    res.json({
      success: true,
      data: { user: result.user, accessToken: result.accessToken },
    });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 500).json({ success: false, message: err.message || 'Google login failed' });
  }
});

// ---- POST /refresh ----
router.post('/refresh', async (req: Request, res: Response) => {
  try {
    const refreshToken = req.cookies.pppm_refresh_token;
    if (!refreshToken) {
      res.status(401).json({ success: false, message: 'No refresh token' });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    const result = await authService.refreshAccessToken(refreshToken, ip);

    // Set new rotated refresh token cookie
    res.cookie('pppm_refresh_token', result.refreshToken, refreshCookieOptions());
    res.json({
      success: true,
      data: { accessToken: result.accessToken },
    });
  } catch (error) {
    const err = error as authService.AuthError;
    res.clearCookie('pppm_refresh_token', { path: '/api/v1/auth' });
    res.status(err.statusCode || 401).json({ success: false, message: err.message || 'Token refresh failed' });
  }
});

// ---- POST /logout ----
router.post('/logout', requireAuth, async (req: Request, res: Response) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    // If we have session info from the refresh token, use it
    const sessionId = req.user?.sessionId || 'unknown';
    await authService.logout(sessionId, req.user!.userId, ip);

    res.clearCookie('pppm_refresh_token', { path: '/api/v1/auth' });
    res.json({ success: true, message: 'Logged out' });
  } catch {
    res.clearCookie('pppm_refresh_token', { path: '/api/v1/auth' });
    res.json({ success: true, message: 'Logged out' });
  }
});

// ---- POST /forgot-password ----
router.post('/forgot-password', authLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = validate(forgotPasswordSchema, req.body);
    if (!parsed.success) {
      // Generic response even for validation errors (anti-enumeration)
      res.json({ success: true, message: 'If an account exists, a recovery code has been sent.' });
      return;
    }

    const result = await authService.forgotPassword(parsed.data.email);
    res.json({ success: true, message: result.message });
  } catch {
    // Always return same response
    res.json({ success: true, message: 'If an account exists, a recovery code has been sent.' });
  }
});

// ---- POST /verify-otp ----
router.post('/verify-otp', authLimiter, async (req: Request, res: Response) => {
  try {
    const { email, otp, purpose } = req.body;
    if (!email || !otp || !purpose) {
      res.status(400).json({ success: false, message: 'Missing required fields' });
      return;
    }
    const result = await authService.verifyOtp(email, otp, purpose);
    res.json({ success: true, data: result });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
});

// ---- POST /reset-password ----
router.post('/reset-password', authLimiter, async (req: Request, res: Response) => {
  try {
    const parsed = validate(resetPasswordSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0], errors: parsed.errors });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    const result = await authService.resetPassword(parsed.data.email, parsed.data.otp, parsed.data.newPassword, ip);
    res.json({ success: true, message: result.message });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
});

// ---- POST /change-password (requires auth) ----
router.post('/change-password', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = validate(changePasswordSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0], errors: parsed.errors });
      return;
    }

    const ip = req.ip || req.socket.remoteAddress;
    const result = await authService.changePassword(req.user!.userId, parsed.data.currentPassword, parsed.data.newPassword, ip);
    res.json({ success: true, message: result.message });
  } catch (error) {
    const err = error as authService.AuthError;
    res.status(err.statusCode || 400).json({ success: false, message: err.message });
  }
});

export default router;
