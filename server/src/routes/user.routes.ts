import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { prisma } from '../index.js';
import { validate, updateProfileSchema } from '../lib/validators.js';
import { getUserSessions, revokeSession, revokeAllOtherSessions } from '../services/auth.service.js';
import { hashIp } from '../lib/security.js';

const router = Router();

// ---- GET /profile ----
router.get('/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, email: true, username: true, name: true, locale: true, themeMode: true,
        twoFaEnabled: true, createdAt: true,
        _count: { select: { capsules: true } },
      },
    });
    if (!user) {
      res.status(404).json({ success: false, message: 'User not found' });
      return;
    }
    res.json({
      success: true,
      data: {
        user: {
          ...user,
          isGuest: !user.email,
          totalCapsules: user._count.capsules,
        },
      },
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load profile' });
  }
});

// ---- PATCH /profile ----
router.patch('/profile', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = validate(updateProfileSchema, req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: parsed.errors[0] });
      return;
    }
    await prisma.user.update({
      where: { id: req.user!.userId },
      data: parsed.data,
    });
    res.json({ success: true, message: 'Profile updated' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to update profile' });
  }
});

// ---- GET /sessions ----
router.get('/sessions', requireAuth, async (req: Request, res: Response) => {
  try {
    const sessions = await getUserSessions(req.user!.userId);
    res.json({ success: true, data: { sessions } });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to load sessions' });
  }
});

// ---- DELETE /sessions/:id ----
router.delete('/sessions/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    await revokeSession(String(req.params.id), req.user!.userId, ip);
    res.json({ success: true, message: 'Session revoked' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to revoke session' });
  }
});

// ---- DELETE /sessions (revoke all others) ----
router.delete('/sessions', requireAuth, async (req: Request, res: Response) => {
  try {
    const ip = req.ip || req.socket.remoteAddress;
    const currentSessionId = req.user?.sessionId || '';
    await revokeAllOtherSessions(req.user!.userId, currentSessionId, ip);
    res.json({ success: true, message: 'All other sessions revoked' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to revoke sessions' });
  }
});

// ---- POST /account/delete ----
router.post('/account/delete', requireAuth, async (req: Request, res: Response) => {
  try {
    const now = new Date();
    const deletionDate = new Date(now);
    deletionDate.setDate(deletionDate.getDate() + 30);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user!.userId },
        data: {
          deletionRequestedAt: now,
          deletionScheduledAt: deletionDate,
        },
      });
      const ip = req.ip || req.socket.remoteAddress;
      await tx.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'ACCOUNT_DELETE_REQUEST',
          ipHash: ip ? hashIp(ip) : null,
        },
      });
    });

    res.json({
      success: true,
      message: `Account locked. Permanent deletion scheduled for ${deletionDate.toISOString()}. You have 30 days to cancel.`,
    });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to process request' });
  }
});

// ---- POST /account/cancel-delete ----
router.post('/account/cancel-delete', requireAuth, async (req: Request, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!user?.deletionScheduledAt) {
      res.status(400).json({ success: false, message: 'No deletion scheduled' });
      return;
    }
    if (user.deletionScheduledAt < new Date()) {
      res.status(400).json({ success: false, message: 'Deletion already processed' });
      return;
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: req.user!.userId },
        data: { deletionRequestedAt: null, deletionScheduledAt: null },
      });
      const ip = req.ip || req.socket.remoteAddress;
      await tx.auditLog.create({
        data: {
          userId: req.user!.userId,
          action: 'ACCOUNT_DELETE_CANCEL',
          ipHash: ip ? hashIp(ip) : null,
        },
      });
    });

    res.json({ success: true, message: 'Account deletion cancelled' });
  } catch {
    res.status(500).json({ success: false, message: 'Failed to cancel deletion' });
  }
});

export default router;
