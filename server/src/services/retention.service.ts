/**
 * Data Retention Service
 *
 * Retention windows:
 * - Guest accounts: 7 days
 * - Notification logs: 90 days
 * - Audit logs: 365 days
 *
 * Deletion SLA:
 * - Immediate lock on request
 * - 30-day grace period (can cancel)
 * - Hard delete after grace period
 * - Backup purge within 35 days total
 */

import { prisma } from '../index.js';

/**
 * Clean up expired guest accounts (older than 7 days)
 */
export async function cleanupGuestAccounts(): Promise<number> {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  try {
    // Find guest identities
    const guestIdentities = await prisma.authIdentity.findMany({
      where: { provider: 'GUEST', createdAt: { lt: cutoff } },
      select: { userId: true },
    });

    const guestUserIds = guestIdentities.map(g => g.userId);
    if (guestUserIds.length === 0) return 0;

    // Delete guest users (cascades to related records)
    const result = await prisma.user.deleteMany({
      where: { id: { in: guestUserIds } },
    });

    console.log(`[RETENTION] Cleaned up ${result.count} expired guest accounts`);
    return result.count;
  } catch (err) {
    console.error('[RETENTION] Guest cleanup error:', err);
    return 0;
  }
}

/**
 * Clean up old notification delivery logs (older than 90 days)
 */
export async function cleanupNotificationLogs(): Promise<number> {
  const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

  try {
    const result = await prisma.notificationDelivery.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });

    console.log(`[RETENTION] Cleaned up ${result.count} old notification logs`);
    return result.count;
  } catch (err) {
    console.error('[RETENTION] Notification cleanup error:', err);
    return 0;
  }
}

/**
 * Clean up old audit logs (older than 365 days)
 */
export async function cleanupAuditLogs(): Promise<number> {
  const cutoff = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);

  try {
    const result = await prisma.auditLog.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });

    console.log(`[RETENTION] Cleaned up ${result.count} old audit logs`);
    return result.count;
  } catch (err) {
    console.error('[RETENTION] Audit cleanup error:', err);
    return 0;
  }
}

/**
 * Process account deletion requests past grace period (30 days)
 */
export async function processAccountDeletions(): Promise<number> {
  const now = new Date();

  try {
    // Find accounts past grace period
    const usersToDelete = await prisma.user.findMany({
      where: {
        deletionScheduledAt: { lte: now },
      },
      select: { id: true, email: true },
    });

    if (usersToDelete.length === 0) return 0;

    // Hard delete (cascading)
    const result = await prisma.user.deleteMany({
      where: { id: { in: usersToDelete.map(u => u.id) } },
    });

    // Audit this action
    for (const user of usersToDelete) {
      await prisma.auditLog.create({
        data: {
          action: 'ACCOUNT_HARD_DELETE',
          entityType: 'User',
          entityId: user.id,
          metadata: JSON.stringify({ email: user.email, deletedAt: now.toISOString() }),
        },
      }).catch(() => {}); // Best effort
    }

    console.log(`[RETENTION] Hard-deleted ${result.count} accounts past grace period`);
    return result.count;
  } catch (err) {
    console.error('[RETENTION] Deletion processing error:', err);
    return 0;
  }
}

/**
 * Clean up expired sessions
 */
export async function cleanupExpiredSessions(): Promise<number> {
  try {
    const result = await prisma.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: new Date() } },
          { revokedAt: { not: null } },
        ],
      },
    });

    console.log(`[RETENTION] Cleaned up ${result.count} expired sessions`);
    return result.count;
  } catch (err) {
    console.error('[RETENTION] Session cleanup error:', err);
    return 0;
  }
}

/**
 * Run all retention jobs
 */
export async function runAllRetentionJobs() {
  console.log('[RETENTION] Starting retention job run...');

  const results = {
    guests: await cleanupGuestAccounts(),
    notifications: await cleanupNotificationLogs(),
    audits: await cleanupAuditLogs(),
    deletions: await processAccountDeletions(),
    sessions: await cleanupExpiredSessions(),
  };

  console.log('[RETENTION] Completed:', results);
  return results;
}

// Schedule retention jobs to run daily (if not in test mode)
if (process.env.NODE_ENV !== 'test') {
  setInterval(() => {
    runAllRetentionJobs().catch(console.error);
  }, 24 * 60 * 60 * 1000); // Daily

  // Initial run after 10 seconds
  setTimeout(() => {
    runAllRetentionJobs().catch(console.error);
  }, 10000);
}
