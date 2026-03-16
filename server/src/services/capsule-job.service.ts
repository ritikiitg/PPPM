import { v4 as uuidv4 } from 'uuid';
import { prisma } from '../index.js';
import { generateMultimodalCapsule, type InputMediaAsset } from './adk.service.js';
import { getStorage } from './storage.service.js';
import {
  initGenerationState,
  updateGenerationState,
  getGenerationPayload,
  getGenerationState,
  type GenerationPayload,
  type GenerationStage,
  type GenerationStatus,
} from './generation-state.service.js';

type AdkStage =
  | 'scene_plan'
  | 'narrative_and_visuals'
  | 'voiceover'
  | 'recap_video'
  | 'action_prompts'
  | 'compose';

interface JobView {
  jobId: string;
  capsuleId: string;
  status: GenerationStatus;
  stage: GenerationStage;
  progress: number;
  etaSeconds: number;
  message: string;
  error?: string;
  result?: {
    title: string;
    narrative: any;
    actionPrompts: string[];
    summary: string;
  };
}

const queuedJobIds: string[] = [];
const payloadByJobId = new Map<string, GenerationPayload>();
let workerRunning = false;

const stageMeta: Record<
  AdkStage,
  { stage: GenerationStage; progress: number; etaSeconds: number; message: string }
> = {
  scene_plan: {
    stage: 'PLANNING',
    progress: 35,
    etaSeconds: 40,
    message: 'Planning your narrative...',
  },
  narrative_and_visuals: {
    stage: 'GENERATING',
    progress: 60,
    etaSeconds: 30,
    message: 'Generating story and visuals...',
  },
  voiceover: {
    stage: 'GENERATING',
    progress: 75,
    etaSeconds: 20,
    message: 'Generating voiceover...',
  },
  recap_video: {
    stage: 'GENERATING',
    progress: 88,
    etaSeconds: 12,
    message: 'Assembling recap video...',
  },
  action_prompts: {
    stage: 'FINALIZING',
    progress: 94,
    etaSeconds: 8,
    message: 'Preparing action prompts...',
  },
  compose: {
    stage: 'FINALIZING',
    progress: 98,
    etaSeconds: 3,
    message: 'Finalizing your capsule...',
  },
};

function enqueueInternal(jobId: string): void {
  if (!queuedJobIds.includes(jobId)) {
    queuedJobIds.push(jobId);
  }
  void runWorker();
}

async function syncJobState(
  jobId: string,
  patch: {
    status?: GenerationStatus;
    stage?: GenerationStage;
    progress?: number;
    etaSeconds?: number;
    message?: string;
    error?: string;
    result?: {
      title: string;
      narrative: any;
      actionPrompts: string[];
      summary: string;
    };
  },
): Promise<void> {
  const status = patch.status || 'RUNNING';
  const stage = patch.stage || 'UNDERSTANDING';
  const etaSeconds = patch.etaSeconds ?? 30;

  await prisma.processingJob.updateMany({
    where: { id: jobId },
    data: {
      status,
      stage,
      etaSeconds,
      ...(patch.error ? { lastError: patch.error } : {}),
      ...(status === 'COMPLETED' ? { completedAt: new Date() } : {}),
    },
  });

  await updateGenerationState(jobId, {
    status,
    stage,
    progress: patch.progress,
    etaSeconds,
    message: patch.message,
    error: patch.error,
    result: patch.result,
  });
}

async function processJob(jobId: string): Promise<void> {
  const job = await prisma.processingJob.findUnique({
    where: { id: jobId },
    select: { id: true, userId: true, capsuleId: true, status: true },
  });
  if (!job) return;
  if (job.status !== 'QUEUED' && job.status !== 'RUNNING') return;

  const payload = payloadByJobId.get(jobId) || (await getGenerationPayload(jobId));
  if (!payload) {
    await syncJobState(jobId, {
      status: 'FAILED',
      stage: 'FINALIZING',
      progress: 100,
      etaSeconds: 0,
      message: 'Generation payload missing',
      error: 'Generation payload missing',
    });
    return;
  }

  await syncJobState(jobId, {
    status: 'RUNNING',
    stage: 'UNDERSTANDING',
    progress: 20,
    etaSeconds: 48,
    message: 'Understanding your story...',
  });

  try {
    const storage = getStorage();
    const mediaRows = await prisma.mediaAsset.findMany({
      where: { capsuleId: job.capsuleId },
      orderBy: { createdAt: 'asc' },
    });

    const mediaAssets: InputMediaAsset[] = mediaRows.map((asset) => ({
      type: asset.type,
      storageUri: asset.storageUri,
      mimeType: asset.mimeType,
      publicUrl: storage.getPublicUrl(asset.storageUri),
    }));

    const result = await generateMultimodalCapsule(payload.memoryText, payload.conversationContext, {
      locale: payload.locale,
      mediaAssets,
      onStage: async (stage) => {
        const meta = stageMeta[stage as AdkStage];
        if (!meta) return;
        await syncJobState(jobId, {
          status: 'RUNNING',
          stage: meta.stage,
          progress: meta.progress,
          etaSeconds: meta.etaSeconds,
          message: meta.message,
        });
      },
    });

    await prisma.memoryCapsule.updateMany({
      where: { id: job.capsuleId, userId: job.userId },
      data: {
        title: result.title,
        narrative: JSON.stringify(result.segments),
        actionPrompts: JSON.stringify(result.actionPrompts),
        summary: result.summary,
        status: 'READY',
      },
    });

    await syncJobState(jobId, {
      status: 'COMPLETED',
      stage: 'FINALIZING',
      progress: 100,
      etaSeconds: 0,
      message: 'Capsule ready',
      result: {
        title: result.title,
        narrative: result.segments,
        actionPrompts: result.actionPrompts,
        summary: result.summary,
      },
    });
  } catch (err) {
    const message = (err as Error).message || 'Generation failed';
    await prisma.memoryCapsule.updateMany({
      where: { id: job.capsuleId, userId: job.userId },
      data: { status: 'FAILED' },
    });

    await syncJobState(jobId, {
      status: 'FAILED',
      stage: 'FINALIZING',
      progress: 100,
      etaSeconds: 0,
      message: 'Generation failed',
      error: message,
    });
  } finally {
    payloadByJobId.delete(jobId);
  }
}

async function runWorker(): Promise<void> {
  if (workerRunning) return;
  workerRunning = true;

  try {
    while (queuedJobIds.length > 0) {
      const next = queuedJobIds.shift();
      if (!next) continue;
      await processJob(next);
    }
  } finally {
    workerRunning = false;
  }
}

export async function enqueueCapsuleGenerationJob(input: {
  userId: string;
  capsuleId: string;
  memoryText: string;
  conversationContext: string;
  locale: string;
}): Promise<{ jobId: string; reused: boolean }> {
  const existing = await prisma.processingJob.findFirst({
    where: {
      userId: input.userId,
      capsuleId: input.capsuleId,
      status: { in: ['QUEUED', 'RUNNING'] },
    },
    orderBy: { createdAt: 'desc' },
  });

  const payload: GenerationPayload = {
    memoryText: input.memoryText,
    conversationContext: input.conversationContext,
    locale: input.locale,
  };

  if (existing) {
    payloadByJobId.set(existing.id, payload);
    await updateGenerationState(existing.id, {
      payload,
      message: 'Generation already in progress',
    });
    enqueueInternal(existing.id);
    return { jobId: existing.id, reused: true };
  }

  const jobId = uuidv4();
  await prisma.processingJob.create({
    data: {
      id: jobId,
      capsuleId: input.capsuleId,
      userId: input.userId,
      idempotencyKey: uuidv4(),
      jobType: 'CAPSULE_GENERATION',
      status: 'QUEUED',
      stage: 'UPLOADING',
      etaSeconds: 60,
    },
  });

  await prisma.memoryCapsule.updateMany({
    where: { id: input.capsuleId, userId: input.userId },
    data: { status: 'PROCESSING' },
  });

  payloadByJobId.set(jobId, payload);
  await initGenerationState({
    jobId,
    userId: input.userId,
    capsuleId: input.capsuleId,
    status: 'QUEUED',
    stage: 'UPLOADING',
    progress: 5,
    etaSeconds: 60,
    message: 'Queued for processing',
    payload,
  });

  enqueueInternal(jobId);
  return { jobId, reused: false };
}

export async function getCapsuleGenerationJob(jobId: string, userId: string): Promise<JobView | null> {
  const job = await prisma.processingJob.findFirst({
    where: { id: jobId, userId },
    select: {
      id: true,
      capsuleId: true,
      status: true,
      stage: true,
      etaSeconds: true,
      lastError: true,
    },
  });
  if (!job) return null;

  const state = await getGenerationState(jobId);
  return {
    jobId: job.id,
    capsuleId: job.capsuleId,
    status: (state?.status || (job.status as GenerationStatus)) as GenerationStatus,
    stage: (state?.stage || (job.stage as GenerationStage)) as GenerationStage,
    progress: state?.progress ?? 0,
    etaSeconds: state?.etaSeconds ?? job.etaSeconds ?? 0,
    message: state?.message || 'Processing',
    error: state?.error || job.lastError || undefined,
    result: state?.result,
  };
}

