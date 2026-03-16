import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { v4 as uuidv4 } from 'uuid';
import { getPublicUrl, getStorage, resolveStorageUriToLocalPath } from './storage.service.js';

interface RecapVideoInput {
  imageStorageUris: string[];
  audioStorageUri?: string | null;
}

interface GeneratedVideoAsset {
  storageUri: string;
  publicUrl: string;
}

let ffmpegAvailable: boolean | null = null;
let ffmpegCommand: string | null = null;

function runCommand(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore' });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

async function loadBundledFfmpeg(): Promise<string | null> {
  try {
    const importer = new Function('m', 'return import(m)');
    const mod = await (importer('@ffmpeg-installer/ffmpeg') as Promise<any>);
    const candidate = mod?.default?.path || mod?.path;
    return typeof candidate === 'string' ? candidate : null;
  } catch {
    return null;
  }
}

async function hasFfmpeg(): Promise<boolean> {
  if (ffmpegAvailable !== null) return ffmpegAvailable;

  try {
    await runCommand('ffmpeg', ['-version']);
    ffmpegCommand = 'ffmpeg';
    ffmpegAvailable = true;
    return true;
  } catch {
    const bundled = await loadBundledFfmpeg();
    if (bundled) {
      try {
        await runCommand(bundled, ['-version']);
        ffmpegCommand = bundled;
        ffmpegAvailable = true;
        return true;
      } catch {
        ffmpegAvailable = false;
      }
    } else {
      ffmpegAvailable = false;
    }
  }

  return ffmpegAvailable;
}

async function safeRemoveDir(dir: string): Promise<void> {
  try {
    await fs.promises.rm(dir, { recursive: true, force: true });
  } catch {
    // ignore cleanup errors
  }
}

export async function generateRecapVideo(input: RecapVideoInput): Promise<GeneratedVideoAsset | null> {
  const localImagePaths = input.imageStorageUris
    .map(uri => resolveStorageUriToLocalPath(uri))
    .filter((p): p is string => Boolean(p && fs.existsSync(p)));

  if (!localImagePaths.length) {
    return null;
  }

  if (!(await hasFfmpeg())) {
    console.warn('[VIDEO] ffmpeg not found. Skipping recap video generation.');
    return null;
  }
  const ffmpeg = ffmpegCommand || 'ffmpeg';

  const tempDir = path.join(os.tmpdir(), `pppm-recap-${uuidv4()}`);
  const framesDir = path.join(tempDir, 'frames');
  await fs.promises.mkdir(framesDir, { recursive: true });

  try {
    const frameCount = Math.min(localImagePaths.length, 6);

    // Normalize frames to consistent 1280x720 JPG files for stable encoding.
    for (let i = 0; i < frameCount; i++) {
      const source = localImagePaths[i];
      const framePath = path.join(framesDir, `frame-${String(i + 1).padStart(3, '0')}.jpg`);
      await runCommand(ffmpeg, [
        '-y',
        '-i', source,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2',
        '-q:v', '2',
        framePath,
      ]);
    }

    const outputPath = path.join(tempDir, 'recap.mp4');
    const audioPath = input.audioStorageUri ? resolveStorageUriToLocalPath(input.audioStorageUri) : null;
    const hasAudio = Boolean(audioPath && fs.existsSync(audioPath));

    const ffmpegArgs = [
      '-y',
      '-framerate', '1/3', // each image is shown for ~3 seconds
      '-i', path.join(framesDir, 'frame-%03d.jpg'),
      ...(hasAudio ? ['-i', audioPath as string] : []),
      '-shortest',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      ...(hasAudio ? ['-c:a', 'aac'] : []),
      '-movflags', '+faststart',
      outputPath,
    ];

    await runCommand(ffmpeg, ffmpegArgs);
    const videoBuffer = await fs.promises.readFile(outputPath);
    const filename = `recap-${uuidv4()}.mp4`;
    const storageUri = await getStorage().upload(videoBuffer, filename, 'video/mp4');

    return {
      storageUri,
      publicUrl: getPublicUrl(storageUri),
    };
  } catch (err) {
    console.error('[VIDEO] Recap generation failed:', err);
    return null;
  } finally {
    await safeRemoveDir(tempDir);
  }
}
