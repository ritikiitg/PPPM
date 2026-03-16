import { prisma } from '../index.js';
import { hashPassword, verifyPassword, generateOtp, hashOtp, verifyOtpHash, hashIp, timingJitter } from '../lib/security.js';
import { signAccessToken, signRefreshToken, hashToken, generateTokenFamilyId, getRefreshTokenExpiry, verifyRefreshToken } from '../lib/tokens.js';
import { v4 as uuidv4 } from 'uuid';

// ---- Custom Error ----
export class AuthError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

// Generic message for enumeration protection
const GENERIC_AUTH_ERROR = 'Invalid credentials';
const GENERIC_RECOVERY_MSG = 'If an account exists, a recovery code has been sent.';

// ---- Register with Email ----
export async function registerWithEmail(
  email: string,
  password: string,
  name?: string,
  username?: string,
  ip?: string
) {
  // Check if email already exists
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    // Anti-enumeration: jitter + generic error
    await timingJitter();
    throw new AuthError(GENERIC_AUTH_ERROR, 409);
  }

  const passwordHash = await hashPassword(password);
  const familyId = generateTokenFamilyId();

  // Create user + identity + session in a transaction
  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        id: uuidv4(),
        email,
        name: name || null,
        username: username || null,
        passwordHash,
      },
    });

    await tx.authIdentity.create({
      data: {
        userId: user.id,
        provider: 'EMAIL_PASSWORD',
        providerUserId: email,
      },
    });

    // Create session with refresh token
    const refreshToken = signRefreshToken({ userId: user.id, sessionId: uuidv4(), familyId });
    const session = await tx.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        tokenFamilyId: familyId,
        ipHash: ip ? hashIp(ip) : null,
        expiresAt: getRefreshTokenExpiry(false),
      },
    });

    // Create audit log
    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'REGISTER',
        entityType: 'User',
        entityId: user.id,
        ipHash: ip ? hashIp(ip) : null,
      },
    });

    const accessToken = signAccessToken({ userId: user.id, email: user.email || undefined, isGuest: false });

    return { user, accessToken, refreshToken, sessionId: session.id };
  });

  return {
    user: { id: result.user.id, email: result.user.email, name: result.user.name, isGuest: false, locale: result.user.locale, themeMode: result.user.themeMode },
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  };
}

// ---- Login with Email ----
export async function loginWithEmail(
  email: string,
  password: string,
  rememberMe = false,
  ip?: string,
  deviceName?: string
) {
  const user = await prisma.user.findUnique({ where: { email } });

  // Anti-enumeration: always hash + jitter even if user not found
  if (!user || !user.passwordHash) {
    await hashPassword('dummy-password-for-timing');
    await timingJitter();
    throw new AuthError(GENERIC_AUTH_ERROR, 401);
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    await timingJitter();
    throw new AuthError(GENERIC_AUTH_ERROR, 401);
  }

  // Check if account is scheduled for deletion
  if (user.deletionScheduledAt && user.deletionScheduledAt > new Date()) {
    throw new AuthError('Account is scheduled for deletion. Cancel deletion to log in.', 403);
  }

  const familyId = generateTokenFamilyId();
  const sessionId = uuidv4();
  const refreshToken = signRefreshToken({ userId: user.id, sessionId, familyId }, rememberMe);

  await prisma.$transaction(async (tx) => {
    await tx.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        tokenFamilyId: familyId,
        deviceName: deviceName || null,
        ipHash: ip ? hashIp(ip) : null,
        rememberMe,
        expiresAt: getRefreshTokenExpiry(rememberMe),
      },
    });

    await tx.auditLog.create({
      data: {
        userId: user.id,
        action: 'LOGIN',
        entityType: 'Session',
        entityId: sessionId,
        ipHash: ip ? hashIp(ip) : null,
      },
    });
  });

  const accessToken = signAccessToken({ userId: user.id, email: user.email || undefined, isGuest: false });

  return {
    user: { id: user.id, email: user.email, name: user.name, isGuest: false, locale: user.locale, themeMode: user.themeMode },
    accessToken,
    refreshToken,
  };
}

// ---- Guest Login ----
export async function loginAsGuest(ip?: string) {
  const guestId = uuidv4();
  const familyId = generateTokenFamilyId();
  const sessionId = uuidv4();

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        id: guestId,
        name: 'Guest',
      },
    });

    await tx.authIdentity.create({
      data: {
        userId: user.id,
        provider: 'GUEST',
        providerUserId: `guest_${guestId}`,
      },
    });

    const refreshToken = signRefreshToken({ userId: user.id, sessionId, familyId });
    await tx.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        tokenFamilyId: familyId,
        ipHash: ip ? hashIp(ip) : null,
        expiresAt: getRefreshTokenExpiry(false), // 7-day TTL for guests
      },
    });

    await tx.auditLog.create({
      data: { userId: user.id, action: 'GUEST_LOGIN', ipHash: ip ? hashIp(ip) : null },
    });

    const accessToken = signAccessToken({ userId: user.id, isGuest: true });

    return { user, accessToken, refreshToken };
  });

  return {
    user: { id: result.user.id, email: null, name: 'Guest', isGuest: true, locale: 'en', themeMode: 'system' },
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
  };
}

// ---- Login with Google ----
export async function loginWithGoogle(idToken: string, ip?: string, deviceName?: string) {
  let payload: {
    sub: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
    aud?: string;
  };

  try {
    const importer = new Function('m', 'return import(m)');
    const mod = await (importer('google-auth-library') as Promise<any>);
    const OAuth2Client = mod.OAuth2Client;
    const expectedClientId = process.env.GOOGLE_CLIENT_ID || undefined;
    const oauthClient = new OAuth2Client(expectedClientId);
    const ticket = await oauthClient.verifyIdToken({
      idToken,
      audience: expectedClientId,
    });
    const verified = ticket.getPayload();
    if (!verified?.sub) {
      throw new AuthError('Invalid Google token', 401);
    }
    payload = {
      sub: verified.sub,
      email: verified.email,
      email_verified: verified.email_verified,
      name: verified.name,
      picture: verified.picture,
      aud: verified.aud,
    };
  } catch (err) {
    if (err instanceof AuthError) throw err;
    throw new AuthError('Google token verification failed', 401);
  }

  if (!payload.sub) throw new AuthError('Invalid Google token: missing sub', 400);
  if (payload.email && payload.email_verified === false) {
    throw new AuthError('Google account email is not verified', 401);
  }

  const googleId = payload.sub;
  const email = payload.email || null;
  const name = payload.name || null;
  const familyId = generateTokenFamilyId();
  const sessionId = uuidv4();

  // Find existing Google identity or create new user
  const existingIdentity = await prisma.authIdentity.findFirst({
    where: { provider: 'GOOGLE', providerUserId: googleId },
    include: { user: true },
  });

  let user;

  if (existingIdentity) {
    user = existingIdentity.user;
    // Update name if provided
    if (name && !user.name) {
      await prisma.user.update({ where: { id: user.id }, data: { name } });
      user.name = name;
    }
  } else {
    // Check if email already exists (merge with existing account)
    let existingUser = email ? await prisma.user.findUnique({ where: { email } }) : null;

    if (existingUser) {
      // Add Google identity to existing user
      await prisma.authIdentity.create({
        data: { userId: existingUser.id, provider: 'GOOGLE', providerUserId: googleId },
      });
      user = existingUser;
    } else {
      // Create new user
      user = await prisma.$transaction(async (tx) => {
        const newUser = await tx.user.create({
          data: { id: uuidv4(), email, name },
        });
        await tx.authIdentity.create({
          data: { userId: newUser.id, provider: 'GOOGLE', providerUserId: googleId },
        });
        await tx.auditLog.create({
          data: { userId: newUser.id, action: 'GOOGLE_REGISTER', entityType: 'User', entityId: newUser.id, ipHash: ip ? hashIp(ip) : null },
        });
        return newUser;
      });
    }
  }

  // Create session
  const refreshToken = signRefreshToken({ userId: user.id, sessionId, familyId });
  await prisma.$transaction(async (tx) => {
    await tx.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        refreshTokenHash: hashToken(refreshToken),
        tokenFamilyId: familyId,
        deviceName: deviceName || null,
        ipHash: ip ? hashIp(ip) : null,
        expiresAt: getRefreshTokenExpiry(false),
      },
    });
    await tx.auditLog.create({
      data: { userId: user.id, action: 'GOOGLE_LOGIN', entityType: 'Session', entityId: sessionId, ipHash: ip ? hashIp(ip) : null },
    });
  });

  const accessToken = signAccessToken({ userId: user.id, email: user.email || undefined, isGuest: false });

  return {
    user: { id: user.id, email: user.email, name: user.name, isGuest: false, locale: user.locale, themeMode: user.themeMode },
    accessToken,
    refreshToken,
  };
}

// ---- Refresh Access Token (with rotation) ----
export async function refreshAccessToken(refreshTokenStr: string, ip?: string) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshTokenStr);
  } catch {
    throw new AuthError('Invalid or expired refresh token', 401);
  }

  const tokenHash = hashToken(refreshTokenStr);
  const session = await prisma.session.findFirst({
    where: {
      id: payload.sessionId,
      userId: payload.userId,
      revokedAt: null,
    },
  });

  if (!session) {
    throw new AuthError('Session not found or revoked', 401);
  }

  // Check if the stored hash matches (rotation detection)
  if (session.refreshTokenHash !== tokenHash) {
    // Possible token reuse attack — revoke entire family
    await prisma.session.updateMany({
      where: { tokenFamilyId: session.tokenFamilyId },
      data: { revokedAt: new Date() },
    });
    await prisma.auditLog.create({
      data: {
        userId: payload.userId,
        action: 'TOKEN_REUSE_DETECTED',
        entityType: 'Session',
        entityId: session.id,
        ipHash: ip ? hashIp(ip) : null,
        metadata: JSON.stringify({ familyId: session.tokenFamilyId }),
      },
    });
    throw new AuthError('Refresh token reuse detected. All sessions in this family have been revoked.', 401);
  }

  if (session.expiresAt < new Date()) {
    throw new AuthError('Session expired', 401);
  }

  // Rotate: issue new refresh token with same family
  const newRefreshToken = signRefreshToken(
    { userId: payload.userId, sessionId: session.id, familyId: session.tokenFamilyId },
    session.rememberMe
  );

  await prisma.session.update({
    where: { id: session.id },
    data: {
      refreshTokenHash: hashToken(newRefreshToken),
      lastActiveAt: new Date(),
      expiresAt: getRefreshTokenExpiry(session.rememberMe),
    },
  });

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user) throw new AuthError('User not found', 401);

  const isGuest = !user.email;
  const accessToken = signAccessToken({ userId: user.id, email: user.email || undefined, isGuest });

  return { accessToken, refreshToken: newRefreshToken };
}

// ---- Forgot Password ----
export async function forgotPassword(email: string) {
  // Always return generic message (anti-enumeration)
  const user = await prisma.user.findUnique({ where: { email } });

  if (user) {
    // Delete any existing OTP challenges for this email+purpose
    await prisma.otpChallenge.deleteMany({
      where: { email, purpose: 'PASSWORD_RESET' },
    });

    const otp = generateOtp();
    await prisma.otpChallenge.create({
      data: {
        userId: user.id,
        email,
        purpose: 'PASSWORD_RESET',
        otpHash: hashOtp(otp),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000), // 10 minutes
      },
    });

    // In dev: log OTP to console. In prod: send email.
    console.log(`[DEV OTP] Password reset OTP for ${email}: ${otp}`);
  }

  await timingJitter();
  return { message: GENERIC_RECOVERY_MSG };
}

// ---- Verify OTP ----
export async function verifyOtp(email: string, otp: string, purpose: string) {
  const challenge = await prisma.otpChallenge.findFirst({
    where: { email, purpose, usedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!challenge) {
    await timingJitter();
    throw new AuthError('Invalid or expired code', 400);
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw new AuthError('Too many attempts. Please request a new code.', 429);
  }

  if (challenge.expiresAt < new Date()) {
    throw new AuthError('Code has expired. Please request a new one.', 400);
  }

  // Increment attempts
  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { attempts: challenge.attempts + 1 },
  });

  const isValid = verifyOtpHash(otp, challenge.otpHash);
  if (!isValid) {
    await timingJitter();
    throw new AuthError('Invalid code', 400);
  }

  // Mark as used
  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { usedAt: new Date() },
  });

  return { valid: true, userId: challenge.userId };
}

// ---- Reset Password ----
export async function resetPassword(email: string, otp: string, newPassword: string, ip?: string) {
  // Verify OTP first
  const { userId } = await verifyOtp(email, otp, 'PASSWORD_RESET');
  if (!userId) throw new AuthError('Invalid reset request', 400);

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction(async (tx) => {
    // Update password
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash },
    });

    // Revoke all sessions (forced re-login)
    await tx.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        userId,
        action: 'PASSWORD_RESET',
        entityType: 'User',
        entityId: userId,
        ipHash: ip ? hashIp(ip) : null,
      },
    });
  });

  return { message: 'Password reset successfully. Please sign in with your new password.' };
}

// ---- Logout ----
export async function logout(sessionId: string, userId: string, ip?: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, userId },
    data: { revokedAt: new Date() },
  });

  await prisma.auditLog.create({
    data: { userId, action: 'LOGOUT', entityType: 'Session', entityId: sessionId, ipHash: ip ? hashIp(ip) : null },
  });
}

// ---- Session Management ----
export async function getUserSessions(userId: string) {
  return prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: {
      id: true,
      deviceName: true,
      deviceType: true,
      geoApprox: true,
      lastActiveAt: true,
      createdAt: true,
      rememberMe: true,
    },
    orderBy: { lastActiveAt: 'desc' },
  });
}

export async function revokeSession(sessionId: string, userId: string, ip?: string) {
  await prisma.session.updateMany({
    where: { id: sessionId, userId },
    data: { revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: { userId, action: 'SESSION_REVOKE', entityType: 'Session', entityId: sessionId, ipHash: ip ? hashIp(ip) : null },
  });
}

export async function revokeAllOtherSessions(userId: string, currentSessionId: string, ip?: string) {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, NOT: { id: currentSessionId } },
    data: { revokedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: { userId, action: 'ALL_SESSIONS_REVOKED', ipHash: ip ? hashIp(ip) : null },
  });
}

// ---- Change Password ----
export async function changePassword(userId: string, currentPassword: string, newPassword: string, ip?: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.passwordHash) throw new AuthError('User not found', 404);

  const valid = await verifyPassword(currentPassword, user.passwordHash);
  if (!valid) throw new AuthError('Current password is incorrect', 400);

  // Check password reuse (same as current)
  const sameAsCurrent = await verifyPassword(newPassword, user.passwordHash);
  if (sameAsCurrent) throw new AuthError('New password must be different from current password', 400);

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { passwordHash } });
    await tx.auditLog.create({
      data: { userId, action: 'PASSWORD_CHANGE', entityType: 'User', entityId: userId, ipHash: ip ? hashIp(ip) : null },
    });
  });

  return { message: 'Password changed successfully' };
}
