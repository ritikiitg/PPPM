import { Request, Response, NextFunction } from 'express';
import { prisma } from '../index.js';

/**
 * Per-user quota limits by account type
 */
const QUOTAS = {
  GUEST: { maxQuickTasks: 15, maxCapsules: 1, maxRequestsPerMinute: 10 },
  FREE: { maxQuickTasks: 40, maxCapsules: 3, maxRequestsPerMinute: 20 },
} as const;

const MAX_TOKENS_PER_REQUEST = 8192;

// In-memory rate tracking (per-user, per-minute)
const userRequestCounts = new Map<string, { count: number; windowStart: number }>();

// Budget tracking (simulated — in production, connect to billing API)
const budgetState = {
  current: 0,
  limit: 100, // $100 daily budget
  alertsSent: { 70: false, 85: false, 100: false } as Record<number, boolean>,
};

/**
 * Per-user rate limit middleware
 */
export function perUserRateLimit(req: Request, res: Response, next: NextFunction) {
  const userId = (req as any).user?.userId;
  if (!userId) return next();

  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minute
  const entry = userRequestCounts.get(userId);

  if (!entry || now - entry.windowStart > windowMs) {
    userRequestCounts.set(userId, { count: 1, windowStart: now });
    return next();
  }

  const isGuest = (req as any).user?.isGuest;
  const maxReqs = isGuest ? QUOTAS.GUEST.maxRequestsPerMinute : QUOTAS.FREE.maxRequestsPerMinute;

  if (entry.count >= maxReqs) {
    return res.status(429).json({
      success: false,
      message: 'Rate limit exceeded. Please wait a moment before trying again.',
      retryAfter: Math.ceil((windowMs - (now - entry.windowStart)) / 1000),
    });
  }

  entry.count++;
  next();
}

/**
 * Capsule creation quota check
 */
export async function checkCapsuleQuota(req: Request, res: Response, next: NextFunction) {
  const userId = (req as any).user?.userId;
  if (!userId) return next();

  try {
    const isGuest = (req as any).user?.isGuest;
    const maxCapsules = isGuest ? QUOTAS.GUEST.maxCapsules : QUOTAS.FREE.maxCapsules;

    const capsuleCount = await prisma.memoryCapsule.count({ where: { userId } });

    if (capsuleCount >= maxCapsules) {
      return res.status(403).json({
        success: false,
        message: `You've reached your capsule limit (${maxCapsules}). Upgrade for more.`,
        quota: { current: capsuleCount, max: maxCapsules },
      });
    }

    next();
  } catch {
    next(); // Don't block on quota check failure
  }
}

/**
 * Budget alert check — called after AI operations
 * Returns alert level if threshold crossed (70%, 85%, 100%)
 */
export function checkBudgetAlert(cost: number): { level: number; throttle: boolean } | null {
  budgetState.current += cost;
  const pct = (budgetState.current / budgetState.limit) * 100;

  for (const threshold of [100, 85, 70]) {
    if (pct >= threshold && !budgetState.alertsSent[threshold]) {
      budgetState.alertsSent[threshold] = true;
      console.warn(`[BUDGET] Alert: ${pct.toFixed(1)}% of daily budget used (threshold: ${threshold}%)`);
      return { level: threshold, throttle: threshold >= 100 };
    }
  }

  return null;
}

/**
 * Throttle middleware — used when budget is exhausted
 */
export function budgetThrottle(req: Request, res: Response, next: NextFunction) {
  const pct = (budgetState.current / budgetState.limit) * 100;

  if (pct >= 100) {
    return res.status(429).json({
      success: false,
      message: "Service is temporarily rate-limited due to high demand. Please try again later.",
    });
  }

  next();
}

/**
 * Get quota info for a user
 */
export async function getQuotaInfo(userId: string, isGuest: boolean) {
  const quotas = isGuest ? QUOTAS.GUEST : QUOTAS.FREE;
  const capsuleCount = await prisma.memoryCapsule.count({ where: { userId } });

  return {
    capsules: { used: capsuleCount, max: quotas.maxCapsules },
    requestsPerMinute: quotas.maxRequestsPerMinute,
    maxTokensPerRequest: MAX_TOKENS_PER_REQUEST,
  };
}

// Reset budget alerts daily
setInterval(() => {
  budgetState.current = 0;
  budgetState.alertsSent = { 70: false, 85: false, 100: false };
}, 24 * 60 * 60 * 1000);
