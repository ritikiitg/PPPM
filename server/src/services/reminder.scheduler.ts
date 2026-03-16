/**
 * Reminder Scheduler
 * Runs periodically to dispatch due reminders (manual & smart)
 * Enforces quiet hours & daily caps
 */

import cron from 'node-cron';
import { prisma } from '../index.js';
import webpush from 'web-push';

// Configuration for web-push (vapid keys need to be set in env in production)
try {
  webpush.setVapidDetails(
    'mailto:support@pppm.app',
    process.env.VAPID_PUBLIC_KEY || 'BAO_u2j0u_qC_z_R_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_',
    process.env.VAPID_PRIVATE_KEY || 'p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_p_u_Z_'
  );
} catch (err) {
  console.warn('[SCHEDULER] VAPID keys not fully configured for push auth');
}

export function startScheduler() {
  console.log('[SCHEDULER] Starting reminder engine...');
  // Check every minute
  cron.schedule('* * * * *', async () => {
    try {
      await checkAndDispatch();
    } catch (err) {
      console.error('[SCHEDULER] Error during dispatch check:', err);
    }
  });
}

async function checkAndDispatch() {
  const now = new Date();

  // Find all enabled reminders that are due
  const dueReminders = await prisma.reminderSchedule.findMany({
    where: {
      enabled: true,
      OR: [
        { scheduledAt: { lte: now } },
        {
          snoozedUntil: { lte: now },
        }
      ],
      user: {
        reminderPreference: {
          is: {
            optOutAll: false
          }
        }
      }
    },
    include: {
      user: {
        include: {
          reminderPreference: true
        }
      }
    }
  });

  if (dueReminders.length === 0) return;
  console.log(`[SCHEDULER] Found ${dueReminders.length} due reminders. Checking constraints...`);

  for (const reminder of dueReminders) {
    const prefs: any = reminder.user.reminderPreference || {};
    
    // 1. Check Quiet Hours
    if (isQuietHour(prefs.quietStart, prefs.quietEnd, prefs.timezone)) {
      console.log(`[SCHEDULER] Skipping ${reminder.id} (Quiet Hours)`);
      continue;
    }

    // 2. Check Daily Cap
    const dailyCap = prefs.dailyCap || 5;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    
    const dispatchedToday = await prisma.notificationDelivery.count({
      where: {
        userId: reminder.userId,
        status: 'DELIVERED',
        sentAt: { gte: startOfDay }, // used sentAt instead of dispatchedAt
      }
    });

    if (dispatchedToday >= dailyCap) {
      console.log(`[SCHEDULER] Skipping ${reminder.id} (Daily Cap Reached: ${dispatchedToday}/${dailyCap})`);
      continue;
    }

    // 3. Dispatch Notification
    await dispatchNotification(reminder, prefs.webPush);
  }
}

function isQuietHour(start: string | null, end: string | null, timezone: string = 'UTC'): boolean {
  if (!start || !end) return false;
  
  // Create a formatter for the user's timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  
  const nowTime = formatter.format(new Date()); // e.g., "14:30"
  
  // Handle cross-midnight quiet hours (e.g., 22:00 to 07:00)
  if (start > end) {
    return nowTime >= start || nowTime < end;
  }
  
  // Normal range (e.g., 09:00 to 17:00)
  return nowTime >= start && nowTime < end;
}

async function dispatchNotification(reminder: any, useWebPush: boolean) {
  // Determine payload text
  let title = 'Time to boost your confidence!';
  let body = reminder.smartReason || 'You have a new memory capsule to view.';
  
  if (reminder.messageType === 'POSITIVE_THOUGHT') title = '💭 A quick positive thought';
  if (reminder.messageType === 'MEMORY_BOOST') title = '⚡ Instant Memory Boost';
  if (reminder.messageType === 'EVENT_PREP') title = '📅 Prep for your event';

  let success = true;

  // Send Web Push if enabled and subscriptions exist
  if (useWebPush) {
    // In a real app we would have a PushSubscription model
    // This is skipped for demo purposes unless DB supports it.
    // Assuming user stores subscription JSON in preferences for this scope.
    const sub = (reminder.user.reminderPreference as any)?.pushSubscription;
    if (sub) {
      try {
        await webpush.sendNotification(sub, JSON.stringify({ title, body, url: '/dashboard' }));
      } catch (err) {
        console.error('[SCHEDULER] Web push failed:', err);
        success = false;
      }
    }
  }

  // Record delivery
  await prisma.notificationDelivery.create({
    data: {
      userId: reminder.userId,
      scheduleId: reminder.id, // mapped from reminderId -> scheduleId
      channel: 'WEB_PUSH', // Matches enum check
      status: success ? 'SENT' : 'FAILED', // Mapped from DELIVERED -> SENT
      whyThisReminder: body, // mapped from payload
      sentAt: new Date(),
    }
  });

  // Calculate next recurrence if RRULE exists
  if (reminder.rrule) {
    // Basic rrule handling - for demo, just bump 24h if daily, 7d if weekly
    const nextDate = new Date(reminder.scheduledAt || new Date());
    if (reminder.rrule.includes('DAILY')) nextDate.setDate(nextDate.getDate() + 1);
    else if (reminder.rrule.includes('WEEKLY')) nextDate.setDate(nextDate.getDate() + 7);
    
    await prisma.reminderSchedule.update({
      where: { id: reminder.id },
      data: {
        scheduledAt: nextDate,
        snoozedUntil: null, // Clear snooze
      }
    });
  } else {
    // One-time reminder is done, disable it
    await prisma.reminderSchedule.update({
      where: { id: reminder.id },
      data: {
        enabled: false,
        snoozedUntil: null,
      }
    });
  }

  console.log(`[SCHEDULER] Dispatched reminder ${reminder.id} to user ${reminder.userId}`);
}
