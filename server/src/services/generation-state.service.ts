import { EventEmitter } from 'node:events';

export type GenerationStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type GenerationStage = 'UPLOADING' | 'UNDERSTANDING' | 'PLANNING' | 'GENERATING' | 'FINALIZING';

export interface GenerationResult {
  title: string;
  narrative: any;
  actionPrompts: string[];
  summary: string;
}

export interface GenerationPayload {
  memoryText: string;
  conversationContext: string;
  locale: string;
}

export interface GenerationState {
  jobId: string;
  userId: string;
  capsuleId: string;
  status: GenerationStatus;
  stage: GenerationStage;
  progress: number;
  etaSeconds: number;
  message: string;
  error?: string;
  payload?: GenerationPayload;
  result?: GenerationResult;
  createdAt: string;
  updatedAt: string;
}

const eventBus = new EventEmitter();
const memoryStateStore = new Map<string, GenerationState>();

let firestoreInit: Promise<any | null> | null = null;
const FIRESTORE_COLLECTION = process.env.FIRESTORE_COLLECTION || 'generation_states';

async function dynamicImport(moduleName: string): Promise<any> {
  return new Function('m', 'return import(m)')(moduleName);
}

async function getFirestoreClient(): Promise<any | null> {
  if (firestoreInit) return firestoreInit;

  firestoreInit = (async () => {
    try {
      const projectId = process.env.FIRESTORE_PROJECT_ID || process.env.GCP_PROJECT_ID || undefined;
      const keyFile = process.env.FIRESTORE_KEY_FILE || undefined;
      const credentialsJson = process.env.FIRESTORE_CREDENTIALS_JSON || undefined;

      const firestoreModule = await dynamicImport('@google-cloud/firestore');
      const options: Record<string, unknown> = {};
      if (projectId) options.projectId = projectId;
      if (keyFile) options.keyFilename = keyFile;
      if (credentialsJson) {
        try {
          options.credentials = JSON.parse(credentialsJson);
        } catch (err) {
          console.error('[STATE] Invalid FIRESTORE_CREDENTIALS_JSON:', (err as Error).message);
        }
      }

      const client = new firestoreModule.Firestore(options);
      console.log('[STATE] Firestore state sync enabled');
      return client;
    } catch (err) {
      console.warn('[STATE] Firestore unavailable, using in-memory state only:', (err as Error).message);
      return null;
    }
  })();

  return firestoreInit;
}

function redactPrivateFields(state: GenerationState): Omit<GenerationState, 'payload'> {
  const { payload: _payload, ...safe } = state;
  return safe;
}

async function persistState(state: GenerationState): Promise<void> {
  const firestore = await getFirestoreClient();
  if (!firestore) return;

  try {
    await firestore.collection(FIRESTORE_COLLECTION).doc(state.jobId).set(state, { merge: true });
  } catch (err) {
    console.error('[STATE] Failed to persist Firestore state:', err);
  }
}

export async function initGenerationState(input: {
  jobId: string;
  userId: string;
  capsuleId: string;
  status?: GenerationStatus;
  stage?: GenerationStage;
  progress?: number;
  etaSeconds?: number;
  message?: string;
  payload?: GenerationPayload;
}): Promise<GenerationState> {
  const now = new Date().toISOString();
  const state: GenerationState = {
    jobId: input.jobId,
    userId: input.userId,
    capsuleId: input.capsuleId,
    status: input.status || 'QUEUED',
    stage: input.stage || 'UPLOADING',
    progress: input.progress ?? 0,
    etaSeconds: input.etaSeconds ?? 60,
    message: input.message || 'Queued',
    payload: input.payload,
    createdAt: now,
    updatedAt: now,
  };

  memoryStateStore.set(state.jobId, state);
  eventBus.emit(state.jobId, redactPrivateFields(state));
  await persistState(state);
  return state;
}

export async function updateGenerationState(
  jobId: string,
  patch: Partial<Omit<GenerationState, 'jobId' | 'createdAt' | 'updatedAt'>>,
): Promise<GenerationState | null> {
  const current = await getGenerationStateInternal(jobId);
  if (!current) return null;

  const next: GenerationState = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  memoryStateStore.set(jobId, next);
  eventBus.emit(jobId, redactPrivateFields(next));
  await persistState(next);
  return next;
}

async function getGenerationStateInternal(jobId: string): Promise<GenerationState | null> {
  const inMemory = memoryStateStore.get(jobId);
  if (inMemory) return inMemory;

  const firestore = await getFirestoreClient();
  if (!firestore) return null;

  try {
    const snapshot = await firestore.collection(FIRESTORE_COLLECTION).doc(jobId).get();
    if (!snapshot.exists) return null;
    const data = snapshot.data() as GenerationState;
    if (!data?.jobId) return null;
    memoryStateStore.set(jobId, data);
    return data;
  } catch (err) {
    console.error('[STATE] Failed to read Firestore state:', err);
    return null;
  }
}

export async function getGenerationState(jobId: string): Promise<Omit<GenerationState, 'payload'> | null> {
  const state = await getGenerationStateInternal(jobId);
  if (!state) return null;
  return redactPrivateFields(state);
}

export async function getGenerationPayload(jobId: string): Promise<GenerationPayload | null> {
  const state = await getGenerationStateInternal(jobId);
  return state?.payload || null;
}

export async function subscribeGenerationState(
  jobId: string,
  listener: (state: Omit<GenerationState, 'payload'>) => void,
): Promise<() => void> {
  const wrapped = (state: Omit<GenerationState, 'payload'>) => listener(state);
  eventBus.on(jobId, wrapped);

  const current = await getGenerationState(jobId);
  if (current) listener(current);

  return () => {
    eventBus.off(jobId, wrapped);
  };
}

