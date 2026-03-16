/**
 * Storage service:
 * - Default: local filesystem (`uploads/`) so the app works without paid cloud storage.
 * - Optional: Google Cloud Storage when credentials + bucket are configured.
 */

import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';

const LOCAL_SCHEME = 'local://';
const GCS_SCHEME = 'gcs://';
const DEFAULT_UPLOAD_DIR = path.resolve(process.cwd(), process.env.LOCAL_UPLOAD_DIR || 'uploads');
const BACKEND_PUBLIC_URL =
  (process.env.BACKEND_PUBLIC_URL || `http://localhost:${process.env.PORT || 3001}`).replace(/\/+$/, '');

type ProviderKind = 'local' | 'gcs';

interface StorageProvider {
  readonly kind: ProviderKind;
  upload(buffer: Buffer, filename: string, mimeType: string): Promise<string>;
  getPublicUrl(storageUri: string): string;
  delete(storageUri: string): Promise<void>;
}

function ensureUploadDirExists() {
  if (!fs.existsSync(DEFAULT_UPLOAD_DIR)) {
    fs.mkdirSync(DEFAULT_UPLOAD_DIR, { recursive: true });
  }
}

function extractLocalFilename(storageUri: string): string {
  return storageUri.replace(LOCAL_SCHEME, '');
}

export function resolveStorageUriToLocalPath(storageUri: string): string | null {
  if (!storageUri.startsWith(LOCAL_SCHEME)) return null;
  return path.join(DEFAULT_UPLOAD_DIR, extractLocalFilename(storageUri));
}

class LocalStorageProvider implements StorageProvider {
  readonly kind: ProviderKind = 'local';

  constructor() {
    ensureUploadDirExists();
  }

  async upload(buffer: Buffer, filename: string, _mimeType: string): Promise<string> {
    const ext = path.extname(filename) || '.bin';
    const safeName = `${uuidv4()}${ext}`;
    const filePath = path.join(DEFAULT_UPLOAD_DIR, safeName);
    await fs.promises.writeFile(filePath, buffer);
    return `${LOCAL_SCHEME}${safeName}`;
  }

  getPublicUrl(storageUri: string): string {
    const filename = extractLocalFilename(storageUri);
    return `${BACKEND_PUBLIC_URL}/uploads/${filename}`;
  }

  async delete(storageUri: string): Promise<void> {
    const filePath = resolveStorageUriToLocalPath(storageUri);
    if (filePath && fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
    }
  }
}

class GCSStorageProvider implements StorageProvider {
  readonly kind: ProviderKind = 'gcs';

  private readonly bucketName: string;
  private readonly projectId: string | undefined;
  private readonly keyFile: string | undefined;
  private readonly credentialsJson: string | undefined;
  private localFallback: LocalStorageProvider;
  private storageClient: any | null = null;

  constructor() {
    this.bucketName = process.env.GCS_BUCKET || '';
    this.projectId = process.env.GCS_PROJECT_ID || undefined;
    this.keyFile = process.env.GCS_KEY_FILE || undefined;
    this.credentialsJson = process.env.GCS_CREDENTIALS_JSON || undefined;
    this.localFallback = new LocalStorageProvider();
  }

  private async getClient() {
    if (this.storageClient) return this.storageClient;

    const { Storage } = await import('@google-cloud/storage');
    const options: Record<string, unknown> = {};

    if (this.projectId) options.projectId = this.projectId;
    if (this.keyFile) options.keyFilename = this.keyFile;
    if (this.credentialsJson) {
      try {
        options.credentials = JSON.parse(this.credentialsJson);
      } catch (err) {
        throw new Error(`Invalid GCS_CREDENTIALS_JSON: ${(err as Error).message}`);
      }
    }

    this.storageClient = new Storage(options);
    return this.storageClient;
  }

  async upload(buffer: Buffer, filename: string, mimeType: string): Promise<string> {
    try {
      const storage = await this.getClient();
      const bucket = storage.bucket(this.bucketName);
      const ext = path.extname(filename) || '.bin';
      const objectPath = `capsules/${uuidv4()}${ext}`;
      const file = bucket.file(objectPath);

      await file.save(buffer, {
        metadata: { contentType: mimeType },
        resumable: false,
        public: true,
      });

      return `${GCS_SCHEME}${this.bucketName}/${objectPath}`;
    } catch (err) {
      console.error('[STORAGE] GCS upload failed. Falling back to local storage.', err);
      return this.localFallback.upload(buffer, filename, mimeType);
    }
  }

  getPublicUrl(storageUri: string): string {
    if (storageUri.startsWith(LOCAL_SCHEME)) {
      return this.localFallback.getPublicUrl(storageUri);
    }
    const objectPath = storageUri.replace(`${GCS_SCHEME}${this.bucketName}/`, '');
    return `https://storage.googleapis.com/${this.bucketName}/${objectPath}`;
  }

  async delete(storageUri: string): Promise<void> {
    if (storageUri.startsWith(LOCAL_SCHEME)) {
      await this.localFallback.delete(storageUri);
      return;
    }

    try {
      const storage = await this.getClient();
      const objectPath = storageUri.replace(`${GCS_SCHEME}${this.bucketName}/`, '');
      await storage.bucket(this.bucketName).file(objectPath).delete();
    } catch (err) {
      console.error('[STORAGE] GCS delete failed.', err);
    }
  }
}

let storageInstance: StorageProvider | null = null;

function shouldUseGcs(): boolean {
  const provider = (process.env.STORAGE_PROVIDER || '').toLowerCase();
  if (provider === 'local') return false;
  if (provider === 'gcs') return true;
  return Boolean(process.env.GCS_BUCKET);
}

export function getStorage(): StorageProvider {
  if (storageInstance) return storageInstance;

  if (shouldUseGcs() && process.env.GCS_BUCKET) {
    console.log('[STORAGE] Provider: gcs');
    storageInstance = new GCSStorageProvider();
  } else {
    console.log('[STORAGE] Provider: local');
    storageInstance = new LocalStorageProvider();
  }

  return storageInstance;
}

export async function saveBase64(base64Data: string, ext: string, mimeType: string): Promise<string> {
  const buffer = Buffer.from(base64Data, 'base64');
  const filename = `generated-${uuidv4()}.${ext}`;
  return getStorage().upload(buffer, filename, mimeType);
}

export function getPublicUrl(storageUri: string): string {
  return getStorage().getPublicUrl(storageUri);
}
