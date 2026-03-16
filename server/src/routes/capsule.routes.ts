import { Router, Request, Response } from 'express';
import multer from 'multer';
import { prisma } from '../index.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { converseClarify, getStatusPhrases } from '../services/gemini.service.js';
import { getStorage } from '../services/storage.service.js';
import { enqueueCapsuleGenerationJob, getCapsuleGenerationJob } from '../services/capsule-job.service.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB per file
});

const router = Router();

// All capsule routes require authentication
router.use(requireAuth);

// GET /capsules/jobs/:jobId — Get generation job status
router.get('/jobs/:jobId', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const job = await getCapsuleGenerationJob(String(req.params.jobId), userId);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Job not found' });
    }
    return res.json({ success: true, data: { job } });
  } catch (err) {
    console.error('[CAPSULE] Job status error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch job status' });
  }
});

// GET /capsules — List user's capsules
router.get('/', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const page = parseInt(req.query.page as string) || 1;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 50);
  const skip = (page - 1) * limit;

  try {
    const [capsules, total] = await Promise.all([
      prisma.memoryCapsule.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        select: {
          id: true,
          title: true,
          status: true,
          isFavorite: true,
          viewCount: true,
          createdAt: true,
          summary: true,
        },
      }),
      prisma.memoryCapsule.count({ where: { userId } }),
    ]);
    res.json({ success: true, data: { capsules, total, page, limit } });
  } catch (err) {
    console.error('[CAPSULE] List error:', err);
    res.json({ success: true, data: { capsules: [], total: 0, page, limit } });
  }
});

// GET /capsules/boost — Get a boost capsule (favorite -> most-watched -> random)
router.get('/boost', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    let capsule = await prisma.memoryCapsule.findFirst({
      where: { userId, isFavorite: true, status: 'READY' },
      orderBy: { viewCount: 'desc' },
    });

    if (!capsule) {
      capsule = await prisma.memoryCapsule.findFirst({
        where: { userId, status: 'READY' },
        orderBy: { viewCount: 'desc' },
      });
    }

    if (!capsule) {
      capsule = await prisma.memoryCapsule.findFirst({
        where: { userId, status: 'READY' },
      });
    }

    if (capsule) {
      await prisma.memoryCapsule.update({
        where: { id: capsule.id },
        data: { viewCount: { increment: 1 } },
      });
    }

    res.json({ success: true, data: { capsule } });
  } catch (err) {
    console.error('[CAPSULE] Boost error:', err);
    res.json({ success: true, data: { capsule: null } });
  }
});

// GET /capsules/:id — Get single capsule with media
router.get('/:id', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const storage = getStorage();
    const capsule = await prisma.memoryCapsule.findFirst({
      where: { id: String(req.params.id), userId },
      include: { media: true },
    });

    if (!capsule) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    await prisma.memoryCapsule.update({
      where: { id: capsule.id },
      data: { viewCount: { increment: 1 } },
    });

    const mediaWithUrl = capsule.media.map(asset => ({
      ...asset,
      url: storage.getPublicUrl(asset.storageUri),
    }));

    return res.json({ success: true, data: { capsule: { ...capsule, media: mediaWithUrl } } });
  } catch (err) {
    console.error('[CAPSULE] Get error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch capsule' });
  }
});

// POST /capsules — Create new capsule
router.post('/', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { title, language } = req.body;

  try {
    const capsule = await prisma.memoryCapsule.create({
      data: {
        userId,
        title: title || 'Untitled Memory',
        language: language || 'en',
        status: 'DRAFT',
      },
    });

    return res.status(201).json({ success: true, data: { capsule } });
  } catch (err) {
    console.error('[CAPSULE] Create error:', err);
    return res.status(500).json({ success: false, message: 'Failed to create capsule' });
  }
});

// PATCH /capsules/:id — Update capsule
router.patch('/:id', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { title, narrative, actionPrompts, summary } = req.body;

  try {
    const capsule = await prisma.memoryCapsule.updateMany({
      where: { id: String(req.params.id), userId },
      data: {
        ...(title && { title }),
        ...(narrative && { narrative }),
        ...(actionPrompts && { actionPrompts: JSON.stringify(actionPrompts) }),
        ...(summary && { summary }),
      },
    });

    if (capsule.count === 0) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    return res.json({ success: true, data: { updated: true } });
  } catch (err) {
    console.error('[CAPSULE] Update error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update capsule' });
  }
});

// PATCH /capsules/:id/favorite — Toggle favorite
router.patch('/:id/favorite', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const capsule = await prisma.memoryCapsule.findFirst({
      where: { id: String(req.params.id), userId },
    });

    if (!capsule) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    const updated = await prisma.memoryCapsule.update({
      where: { id: capsule.id },
      data: { isFavorite: !capsule.isFavorite },
    });

    return res.json({ success: true, data: { capsuleId: updated.id, isFavorite: updated.isFavorite } });
  } catch (err) {
    console.error('[CAPSULE] Favorite error:', err);
    return res.status(500).json({ success: false, message: 'Failed to toggle favorite' });
  }
});

// DELETE /capsules/:id — Delete capsule
router.delete('/:id', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const result = await prisma.memoryCapsule.deleteMany({
      where: { id: String(req.params.id), userId },
    });

    if (result.count === 0) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    return res.json({ success: true, message: 'Capsule deleted' });
  } catch (err) {
    console.error('[CAPSULE] Delete error:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete capsule' });
  }
});

// POST /capsules/:id/converse — AI conversation about a memory
router.post('/:id/converse', async (req: Request, res: Response) => {
  const { memoryText, history } = req.body;

  try {
    const aiResponse = await converseClarify(
      memoryText || '',
      (history || []).map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'model',
        text: m.text,
      })),
    );

    return res.json({ success: true, data: { response: aiResponse } });
  } catch (err) {
    console.error('[CAPSULE] Converse error:', err);
    return res.json({
      success: true,
      data: { response: "That's a wonderful memory! Could you tell me more about how it made you feel?" },
    });
  }
});

// POST /capsules/:id/generate — Enqueue async capsule generation job
router.post('/:id/generate', async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;
  const { memoryText, conversationContext, locale } = req.body;

  try {
    const capsule = await prisma.memoryCapsule.findFirst({
      where: { id: String(req.params.id), userId },
      select: { id: true, language: true },
    });

    if (!capsule) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    const enqueued = await enqueueCapsuleGenerationJob({
      userId,
      capsuleId: capsule.id,
      memoryText: memoryText || '',
      conversationContext: conversationContext || '',
      locale: locale || capsule.language || 'en',
    });

    return res.json({
      success: true,
      data: {
        capsuleId: capsule.id,
        jobId: enqueued.jobId,
        status: 'QUEUED',
        reused: enqueued.reused,
      },
    });
  } catch (err) {
    console.error('[CAPSULE] Generate enqueue error:', err);
    return res.status(500).json({ success: false, message: 'Failed to enqueue capsule generation' });
  }
});

// POST /capsules/:id/media — Upload media
router.post('/:id/media', upload.single('file'), async (req: Request, res: Response) => {
  const userId = (req as any).user.userId;

  try {
    const capsule = await prisma.memoryCapsule.findFirst({
      where: { id: String(req.params.id), userId },
    });

    if (!capsule) {
      return res.status(404).json({ success: false, message: 'Capsule not found' });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    const storage = getStorage();
    const storageUri = await storage.upload(req.file.buffer, req.file.originalname, req.file.mimetype);

    let type = 'OTHER';
    if (req.file.mimetype.startsWith('image/')) type = 'IMAGE';
    else if (req.file.mimetype.startsWith('video/')) type = 'VIDEO';
    else if (req.file.mimetype.startsWith('audio/')) type = 'AUDIO';

    const asset = await prisma.mediaAsset.create({
      data: {
        capsuleId: capsule.id,
        type,
        storageUri,
        sizeBytes: req.file.size,
        mimeType: req.file.mimetype,
      },
    });

    return res.json({
      success: true,
      data: { assetId: asset.id, capsuleId: capsule.id, url: storage.getPublicUrl(storageUri) },
    });
  } catch (err) {
    console.error('[CAPSULE] Media upload error:', err);
    return res.status(500).json({ success: false, message: 'Failed to upload media' });
  }
});

// GET /capsules/status-phrases/:locale — Get localized processing phrases
router.get('/status-phrases/:locale', async (req: Request, res: Response) => {
  try {
    const phrases = await getStatusPhrases(String(req.params.locale) || 'en');
    return res.json({ success: true, data: { phrases } });
  } catch {
    return res.json({
      success: true,
      data: {
        phrases: {
          uploading: 'Uploading your memories...',
          understanding: 'Understanding your story...',
          planning: 'Planning your narrative...',
          generating: 'Generating your capsule...',
          finalizing: 'Finalizing your experience...',
        },
      },
    });
  }
});

export default router;

