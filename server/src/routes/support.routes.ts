import { Router, Request, Response } from 'express';
import { prisma } from '../index.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { converseClarify } from '../services/gemini.service.js';

const router = Router();

router.use(requireAuth);

// ---- SUPPORT AI CHAT ----

// POST /support/chat — AI-first support chat
router.post('/chat', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { message, history } = req.body;

  try {
    // Track AI attempts for escalation logic
    const existingTickets = await prisma.supportTicket.findMany({
      where: { userId, status: 'OPEN' },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    let aiAttempts = existingTickets[0]?.aiAttempts || 0;

    // Use Gemini for support response
    const aiResponse = await converseClarify(
      `[SUPPORT QUERY] ${message}`,
      (history || []).map((m: any) => ({ role: m.role === 'user' ? 'user' as const : 'model' as const, text: m.text })),
    );

    aiAttempts++;

    // Update AI attempt count if ticket exists
    if (existingTickets[0]) {
      await prisma.supportTicket.update({
        where: { id: existingTickets[0].id },
        data: { aiAttempts },
      });
    }

    // Auto-escalation check: unresolved after 2 AI attempts
    const shouldAutoEscalate = aiAttempts >= 2 && !aiResponse.toLowerCase().includes('resolved');

    res.json({
      success: true,
      data: {
        response: aiResponse,
        aiAttempts,
        shouldAutoEscalate,
      },
    });
  } catch (err) {
    console.error('[SUPPORT] Chat error:', err);
    res.json({
      success: true,
      data: {
        response: "I'm having trouble connecting. Would you like to talk to a human support agent?",
        aiAttempts: 0,
        shouldAutoEscalate: true,
      },
    });
  }
});

// ---- ESCALATION ----

// POST /support/escalate — Explicit human escalation request
router.post('/escalate', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { subject, description, reason } = req.body;

  try {
    // Determine severity and SLA
    const severity = determineSeverity(reason || '', description || '');
    const slaHours = severity === 'CRITICAL' ? 12 : severity === 'HIGH' ? 24 : 48;
    const assignedTo = severity === 'CRITICAL' || reason?.includes('security')
      ? 'security@pppm.app'
      : 'support@pppm.app';

    const ticket = await prisma.supportTicket.create({
      data: {
        userId,
        subject: subject || 'Human support requested',
        description: description || '',
        reason: reason || 'EXPLICIT_REQUEST',
        severity,
        priority: severity === 'CRITICAL' ? 'CRITICAL' : severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
        status: 'OPEN',
        slaDeadline: new Date(Date.now() + slaHours * 60 * 60 * 1000),
        assignedTo,
      },
    });

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'SUPPORT_ESCALATION',
        entityType: 'SupportTicket',
        entityId: ticket.id,
        metadata: JSON.stringify({ reason, severity, assignedTo }),
      },
    });

    res.json({
      success: true,
      data: {
        ticketId: ticket.id,
        severity,
        slaHours,
        assignedTo,
        message: `Your request has been escalated. A human agent will respond within ${slaHours} hours.`,
      },
    });
  } catch (err) {
    console.error('[SUPPORT] Escalation error:', err);
    res.status(500).json({ success: false, message: 'Failed to create escalation ticket' });
  }
});

// POST /support/tickets/:id/escalate — Escalate existing ticket
router.post('/tickets/:id/escalate', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const ticketId = String(req.params.id);
  const { reason } = req.body;

  try {
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: ticketId, userId },
    });

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Ticket not found' });
    }

    const severity = determineSeverity(reason || '', ticket.description || '');
    const slaHours = severity === 'CRITICAL' ? 12 : severity === 'HIGH' ? 24 : 48;
    const assignedTo = severity === 'CRITICAL' ? 'security@pppm.app' : 'support@pppm.app';

    await prisma.supportTicket.update({
      where: { id: ticketId },
      data: {
        reason: reason || 'ESCALATED',
        severity,
        priority: severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
        slaDeadline: new Date(Date.now() + slaHours * 60 * 60 * 1000),
        assignedTo,
      },
    });

    res.json({
      success: true,
      data: { ticketId, severity, slaHours, assignedTo },
    });
  } catch (err) {
    console.error('[SUPPORT] Ticket escalation error:', err);
    res.status(500).json({ success: false, message: 'Failed to escalate ticket' });
  }
});

// GET /support/tickets — List user's tickets
router.get('/tickets', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    res.json({ success: true, data: { tickets } });
  } catch {
    res.json({ success: true, data: { tickets: [] } });
  }
});

// ---- HELPERS ----

function determineSeverity(reason: string, description: string): string {
  const text = `${reason} ${description}`.toLowerCase();

  // Critical: safety risks, self-harm, security/account lockout
  if (text.match(/self[- ]harm|suicid|emergency|safety|urgent/)) return 'CRITICAL';
  if (text.match(/security|locked out|hacked|compromised|data breach/)) return 'CRITICAL';

  // High: account issues, payment, data loss
  if (text.match(/account deletion|lost data|payment|billing|cannot access/)) return 'HIGH';

  // Medium: everything else
  return 'MEDIUM';
}

export default router;
