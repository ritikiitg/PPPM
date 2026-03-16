import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { quickGenAI } from '../services/adk.service.js';

const router = Router();

router.use(requireAuth);

// GET /reminders — List user's reminders
router.get('/', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const schedules = await prisma.reminderSchedule.findMany({
      where: { userId },
      orderBy: { scheduledAt: 'asc' },
    });
    res.json({ success: true, data: { reminders: schedules } });
  } catch {
    res.json({ success: true, data: { reminders: [] } });
  }
});

// POST /reminders — Create manual reminder
router.post('/', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { messageType, scheduledAt, rrule } = req.body;

  try {
    const schedule = await prisma.reminderSchedule.create({
      data: {
        userId,
        kind: 'MANUAL',
        messageType: messageType || 'MEMORY_BOOST',
        scheduledAt: scheduledAt ? new Date(scheduledAt) : null,
        rrule: rrule || null,
        enabled: true,
      },
    });

    res.status(201).json({ success: true, data: { reminder: schedule } });
  } catch (err) {
    console.error('[REMINDER] Create error:', err);
    res.status(500).json({ success: false, message: 'Failed to create reminder' });
  }
});

// PATCH /reminders/:id — Toggle or update reminder
router.patch('/:id', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { enabled, snoozedUntil } = req.body;

  try {
    const updated = await prisma.reminderSchedule.updateMany({
      where: { id: String(req.params.id), userId },
      data: {
        ...(enabled !== undefined && { enabled }),
        ...(snoozedUntil && { snoozedUntil: new Date(snoozedUntil) }),
      },
    });

    if (updated.count === 0) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    res.json({ success: true, data: { updated: true } });
  } catch (err) {
    console.error('[REMINDER] Update error:', err);
    res.status(500).json({ success: false, message: 'Failed to update reminder' });
  }
});

// DELETE /reminders/:id — Delete reminder
router.delete('/:id', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const result = await prisma.reminderSchedule.deleteMany({
      where: { id: String(req.params.id), userId },
    });

    if (result.count === 0) {
      return res.status(404).json({ success: false, message: 'Reminder not found' });
    }

    res.json({ success: true, message: 'Reminder deleted' });
  } catch (err) {
    console.error('[REMINDER] Delete error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete reminder' });
  }
});

// GET /reminders/smart — Generate AI smart reminder
router.get('/smart', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    // 1. Fetch user's favorite or recent capsules
    const capsules = await prisma.memoryCapsule.findMany({
      where: { userId, status: 'READY' },
      orderBy: { createdAt: 'desc' },
      take: 3,
      select: { title: true, summary: true }
    });

    if (capsules.length === 0) {
      return res.json({
        success: true,
        data: {
          suggestion: {
            messageType: 'MEMORY_BOOST',
            smartReason: "You haven't recorded any memories yet. Start by creating your first confidence capsule!",
            suggestedTime: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString() // 2 hours from now
          }
        }
      });
    }

    // 2. Ask Gemini to suggest a reminder reason
    const context = capsules.map(c => `- ${c.title}: ${c.summary}`).join('\n');
    const prompt = `Based on these recent memories, suggest a short, encouraging reason to view them again:\n${context}`;
    
    const reason = await quickGenAI(
      prompt,
      "You are PPPM, an AI that boosts confidence. Output exactly ONE short sentence (max 15 words) explaining why re-visiting these memories will help the user feel confident right now. Do not use quotes."
    );

    res.json({
      success: true,
      data: {
        suggestion: {
          messageType: 'MEMORY_BOOST',
          smartReason: reason || "Revisit your past successes to fuel your confidence today.",
          suggestedTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString() // 4 hours from now
        }
      }
    });

  } catch (err) {
    console.error('[REMINDER] Smart generation error:', err);
    res.json({
      success: true,
      data: {
        suggestion: {
          messageType: 'MEMORY_BOOST',
          smartReason: "Take a moment to reflect on your journey.",
          suggestedTime: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString()
        }
      }
    });
  }
});

// GET /reminders/preferences — Get notification preferences
router.get('/preferences', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    let prefs = await prisma.reminderPreference.findUnique({
      where: { userId },
    });

    if (!prefs) {
      prefs = await prisma.reminderPreference.create({
        data: { userId },
      });
    }

    res.json({ success: true, data: { preferences: prefs } });
  } catch (err) {
    console.error('[REMINDER] Preferences error:', err);
    res.json({
      success: true,
      data: {
        preferences: {
          timezone: 'UTC', quietStart: '22:00', quietEnd: '07:00',
          dailyCap: 5, webPush: true, email: false, optOutAll: false,
        },
      },
    });
  }
});

// PATCH /reminders/preferences — Update notification preferences
router.patch('/preferences', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { timezone, quietStart, quietEnd, dailyCap, webPush, email, optOutAll } = req.body;

  try {
    const prefs = await prisma.reminderPreference.upsert({
      where: { userId },
      create: { userId, timezone, quietStart, quietEnd, dailyCap, webPush, email, optOutAll },
      update: {
        ...(timezone && { timezone }),
        ...(quietStart !== undefined && { quietStart }),
        ...(quietEnd !== undefined && { quietEnd }),
        ...(dailyCap !== undefined && { dailyCap }),
        ...(webPush !== undefined && { webPush }),
        ...(email !== undefined && { email }),
        ...(optOutAll !== undefined && { optOutAll }),
      },
    });

    // Log consent change
    if (webPush !== undefined || email !== undefined || optOutAll !== undefined) {
      await prisma.notificationConsentEvent.create({
        data: {
          userId,
          channel: optOutAll !== undefined ? 'ALL' : webPush !== undefined ? 'WEB_PUSH' : 'EMAIL',
          action: optOutAll ? 'REVOKED' : 'GRANTED',
          source: 'settings_page',
        },
      });
    }

    res.json({ success: true, data: { preferences: prefs } });
  } catch (err) {
    console.error('[REMINDER] Update prefs error:', err);
    res.status(500).json({ success: false, message: 'Failed to update preferences' });
  }
});

export default router;
