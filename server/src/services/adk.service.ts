/**
 * Multimodal capsule pipeline using Google GenAI SDK.
 *
 * Task routing intent from the plan:
 * - quick tasks: one-shot text generation
 * - visual generation: staged pipeline (scene plan -> narrative -> visuals -> voiceover -> recap)
 */

import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { saveBase64, getPublicUrl, resolveStorageUriToLocalPath } from './storage.service.js';
import { generateRecapVideo } from './video.service.js';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GENAI_TEXT_MODEL = process.env.GENAI_TEXT_MODEL || 'gemini-2.0-flash';
const GENAI_IMAGE_MODEL = process.env.GENAI_IMAGE_MODEL || GENAI_TEXT_MODEL;
const GENAI_TTS_MODEL = process.env.GENAI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
const GENAI_TTS_VOICE = process.env.GENAI_TTS_VOICE || 'Aoede';
const MAX_INLINE_BYTES = 7 * 1024 * 1024;

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    if (!GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
  }
  return client;
}

export interface InputMediaAsset {
  type: string;
  storageUri: string;
  mimeType?: string | null;
  publicUrl?: string;
}

export interface CapsuleSegment {
  type: 'text' | 'image' | 'audio' | 'video';
  content: string;
  caption?: string;
}

export interface MultimodalCapsule {
  title: string;
  segments: CapsuleSegment[];
  actionPrompts: string[];
  summary: string;
}

interface Scene {
  description: string;
  visualPrompt: string;
  narration: string;
}

interface VisualAsset {
  storageUri: string;
  publicUrl: string;
}

interface AudioAsset {
  storageUri: string;
  publicUrl: string;
}

export type TaskType = 'quick_chat' | 'support' | 'visual_generation' | 'status_phrases';
export type CapsulePipelineStage =
  | 'scene_plan'
  | 'narrative_and_visuals'
  | 'voiceover'
  | 'recap_video'
  | 'action_prompts'
  | 'compose';

export function routeTask(context: string): TaskType {
  const lower = context.toLowerCase();
  if (lower.includes('[support') || lower.includes('help me') || lower.includes('issue')) return 'support';
  if (lower.includes('generate') || lower.includes('capsule') || lower.includes('memory')) return 'visual_generation';
  return 'quick_chat';
}

export async function quickGenAI(prompt: string, systemInstruction: string): Promise<string> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: GENAI_TEXT_MODEL,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: {
      systemInstruction,
      maxOutputTokens: 500,
      temperature: 0.7,
    },
  });
  return response.text || '';
}

function inferMime(localPath: string, fallback?: string | null): string {
  if (fallback) return fallback;
  const ext = path.extname(localPath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.mp3') return 'audio/mpeg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.ogg') return 'audio/ogg';
  return 'image/jpeg';
}

function inferExtFromMime(mimeType: string, fallback: string): string {
  const mime = mimeType.toLowerCase();
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mp4')) return 'mp4';
  return fallback;
}

function normalizeMediaType(type: string): 'IMAGE' | 'AUDIO' | 'VIDEO' | 'OTHER' {
  const t = type.toUpperCase();
  if (t.includes('IMAGE')) return 'IMAGE';
  if (t.includes('AUDIO')) return 'AUDIO';
  if (t.includes('VIDEO')) return 'VIDEO';
  return 'OTHER';
}

async function buildMediaParts(mediaAssets: InputMediaAsset[]): Promise<any[]> {
  const parts: any[] = [];

  if (!mediaAssets.length) return parts;

  parts.push({
    text: `User uploaded ${mediaAssets.length} media item(s). Use them to ground memory scenes and details.`,
  });

  for (const [index, asset] of mediaAssets.slice(0, 6).entries()) {
    const mediaType = normalizeMediaType(asset.type);
    const publicUrl = asset.publicUrl || getPublicUrl(asset.storageUri);

    parts.push({
      text: `Media ${index + 1}: type=${mediaType}, mime=${asset.mimeType || 'unknown'}, url=${publicUrl}`,
    });

    // Include local image/audio bytes for true multimodal grounding.
    const localPath = resolveStorageUriToLocalPath(asset.storageUri);
    if (!localPath || !fs.existsSync(localPath)) continue;
    if (mediaType !== 'IMAGE' && mediaType !== 'AUDIO') continue;

    const stats = await fs.promises.stat(localPath);
    if (stats.size > MAX_INLINE_BYTES) continue;

    const data = await fs.promises.readFile(localPath);
    parts.push({
      inlineData: {
        mimeType: inferMime(localPath, asset.mimeType),
        data: data.toString('base64'),
      },
    });
  }

  return parts;
}

async function scenePlan(
  memoryText: string,
  conversationContext: string,
  locale: string,
  mediaAssets: InputMediaAsset[],
): Promise<{ title: string; scenes: Scene[]; summary: string }> {
  const ai = getClient();
  const mediaParts = await buildMediaParts(mediaAssets);

  const response = await ai.models.generateContent({
    model: GENAI_TEXT_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Create a confidence-capsule scene plan.

Memory text:
${memoryText || '(none provided)'}

Conversation context:
${conversationContext || '(none provided)'}

Target locale: ${locale}`,
          },
          ...mediaParts,
        ],
      },
    ],
    config: {
      systemInstruction: `You are PPPM's scene planner for multimodal confidence capsules.

Output strict JSON:
{
  "title": "short inspiring title",
  "scenes": [
    {
      "description": "what happened",
      "visualPrompt": "detailed image generation prompt",
      "narration": "2-3 sentence narration in second person"
    }
  ],
  "summary": "one sentence summary"
}

Rules:
- 3 to 4 scenes
- keep emotional arc uplifting and grounded
- mention concrete details from memory/media when available
- narration must be plain text`,
      maxOutputTokens: 1600,
      temperature: 0.7,
      responseMimeType: 'application/json',
    },
  });

  const parsed = JSON.parse(response.text || '{}');
  const scenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];

  return {
    title: parsed.title || 'My Confidence Moment',
    scenes:
      scenes.length > 0
        ? scenes
        : [
            {
              description: 'Your memory moment',
              visualPrompt: 'Warm uplifting visual about personal growth and confidence',
              narration: 'You faced a challenge and found your strength in the moment.',
            },
          ],
    summary: parsed.summary || 'A preserved positive memory.',
  };
}

async function narrativeBuild(scenes: Scene[], locale: string): Promise<string[]> {
  const ai = getClient();

  const response = await ai.models.generateContent({
    model: GENAI_TEXT_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Expand the following scene narrations into richer paragraphs in locale ${locale}:

${scenes
  .map((scene, i) => `Scene ${i + 1}: ${scene.narration}`)
  .join('\n\n')}`,
          },
        ],
      },
    ],
    config: {
      systemInstruction: `Output a JSON array of strings (one paragraph per scene).
Each paragraph:
- 3-5 sentences
- second-person voice ("You...")
- emotionally supportive and confidence-building
- plain text only`,
      maxOutputTokens: 1300,
      temperature: 0.8,
      responseMimeType: 'application/json',
    },
  });

  const parsed = JSON.parse(response.text || '[]');
  if (!Array.isArray(parsed)) {
    return scenes.map(scene => scene.narration);
  }

  return parsed.map((paragraph, i) => String(paragraph || scenes[i]?.narration || ''));
}

async function visualAssembly(scenes: Scene[]): Promise<Array<VisualAsset | null>> {
  const ai = getClient();
  const assets: Array<VisualAsset | null> = [];

  for (const scene of scenes) {
    try {
      const response = await ai.models.generateContent({
        model: GENAI_IMAGE_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Generate a warm, uplifting visual for this scene: ${scene.visualPrompt}`,
              },
            ],
          },
        ],
        config: {
          responseModalities: ['TEXT', 'IMAGE'],
          maxOutputTokens: 256,
        },
      });

      let generated: VisualAsset | null = null;
      const parts = response.candidates?.[0]?.content?.parts || [];
      for (const part of parts) {
        if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith('image/')) {
          const ext = inferExtFromMime(part.inlineData.mimeType, 'jpg');
          const storageUri = await saveBase64(part.inlineData.data, ext, part.inlineData.mimeType);
          generated = {
            storageUri,
            publicUrl: getPublicUrl(storageUri),
          };
          break;
        }
      }

      assets.push(generated);
    } catch (err) {
      console.error('[ADK] image generation failed for one scene:', err);
      assets.push(null);
    }
  }

  return assets;
}

async function generateVoiceoverAudio(narratives: string[], locale: string): Promise<AudioAsset | null> {
  if (!narratives.length) return null;
  const ai = getClient();

  const script = narratives.join('\n\n');
  try {
    const response = await ai.models.generateContent({
      model: GENAI_TTS_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Create a warm, motivational voiceover in locale ${locale} from this script:\n\n${script}`,
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: GENAI_TTS_VOICE,
            },
          },
        },
        maxOutputTokens: 1024,
      } as any,
    });

    const parts = response.candidates?.[0]?.content?.parts || [];
    for (const part of parts) {
      if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith('audio/')) {
        const ext = inferExtFromMime(part.inlineData.mimeType, 'wav');
        const storageUri = await saveBase64(part.inlineData.data, ext, part.inlineData.mimeType);
        return {
          storageUri,
          publicUrl: getPublicUrl(storageUri),
        };
      }
    }
  } catch (err) {
    console.error('[ADK] voiceover generation failed:', err);
  }

  return null;
}

async function generateActionPrompts(title: string, summary: string, locale: string): Promise<string[]> {
  const ai = getClient();

  try {
    const response = await ai.models.generateContent({
      model: GENAI_TEXT_MODEL,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Generate 3 action prompts for tomorrow for this capsule.
Title: ${title}
Summary: ${summary}
Locale: ${locale}`,
            },
          ],
        },
      ],
      config: {
        systemInstruction: `Return strict JSON array with exactly 3 strings.
Each prompt must:
- start with one emoji
- be one clear actionable sentence
- reinforce confidence`,
        maxOutputTokens: 320,
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '[]');
    if (Array.isArray(parsed) && parsed.length === 3) {
      return parsed.map(item => String(item));
    }
    return defaultPrompts();
  } catch {
    return defaultPrompts();
  }
}

function defaultPrompts(): string[] {
  return [
    '1) Take 3 deep breaths and replay this moment before your next challenge.',
    '2) Write one sentence about what this memory proves about you.',
    '3) Use this confidence in one concrete action tomorrow morning.',
  ];
}

function toUploadedMediaSegments(mediaAssets: InputMediaAsset[]): CapsuleSegment[] {
  const segments: CapsuleSegment[] = [];

  for (const asset of mediaAssets) {
    const mediaType = normalizeMediaType(asset.type);
    const url = asset.publicUrl || getPublicUrl(asset.storageUri);

    if (mediaType === 'IMAGE') {
      segments.push({
        type: 'image',
        content: url,
        caption: 'Your uploaded memory visual',
      });
      continue;
    }

    if (mediaType === 'AUDIO') {
      segments.push({
        type: 'audio',
        content: url,
        caption: 'Your uploaded memory audio',
      });
      continue;
    }

    if (mediaType === 'VIDEO') {
      segments.push({
        type: 'video',
        content: url,
        caption: 'Your uploaded memory video',
      });
    }
  }

  return segments;
}

export async function generateMultimodalCapsule(
  memoryText: string,
  conversationContext: string,
  options?: {
    locale?: string;
    mediaAssets?: InputMediaAsset[];
    onStage?: (stage: CapsulePipelineStage) => Promise<void> | void;
  },
): Promise<MultimodalCapsule> {
  const locale = options?.locale || 'en';
  const mediaAssets = options?.mediaAssets || [];

  const emitStage = async (stage: CapsulePipelineStage) => {
    if (options?.onStage) {
      await options.onStage(stage);
    }
  };

  try {
    await emitStage('scene_plan');
    const plan = await scenePlan(memoryText, conversationContext, locale, mediaAssets);

    await emitStage('narrative_and_visuals');
    const [narratives, generatedVisuals] = await Promise.all([
      narrativeBuild(plan.scenes, locale),
      visualAssembly(plan.scenes),
    ]);

    await emitStage('voiceover');
    const voiceover = await generateVoiceoverAudio(narratives, locale);

    await emitStage('recap_video');
    const recapVideo = await generateRecapVideo({
      imageStorageUris: generatedVisuals
        .map(item => item?.storageUri || '')
        .filter(Boolean),
      audioStorageUri: voiceover?.storageUri,
    });

    await emitStage('action_prompts');
    const actionPrompts = await generateActionPrompts(plan.title, plan.summary, locale);

    await emitStage('compose');
    const segments: CapsuleSegment[] = [];
    const uploadedImageSegments = toUploadedMediaSegments(mediaAssets).filter(seg => seg.type === 'image');
    let uploadedImageIndex = 0;

    for (let i = 0; i < plan.scenes.length; i++) {
      segments.push({
        type: 'text',
        content: narratives[i] || plan.scenes[i].narration,
      });

      const visual = generatedVisuals[i];
      if (visual?.publicUrl) {
        segments.push({
          type: 'image',
          content: visual.publicUrl,
          caption: plan.scenes[i].description,
        });
      } else if (uploadedImageSegments[uploadedImageIndex]) {
        segments.push(uploadedImageSegments[uploadedImageIndex]);
        uploadedImageIndex += 1;
      }
    }

    if (voiceover?.publicUrl) {
      segments.push({
        type: 'audio',
        content: voiceover.publicUrl,
        caption: 'AI-generated voiceover',
      });
    }

    if (recapVideo?.publicUrl) {
      segments.push({
        type: 'video',
        content: recapVideo.publicUrl,
        caption: 'AI-generated recap video',
      });
    }

    const supportingMedia = toUploadedMediaSegments(mediaAssets).filter(
      seg => seg.type === 'audio' || seg.type === 'video',
    );
    segments.push(...supportingMedia);

    return {
      title: plan.title,
      segments,
      actionPrompts,
      summary: plan.summary,
    };
  } catch (err) {
    console.error('[ADK] pipeline failed, using text fallback:', err);

    const fallbackText = await quickGenAI(
      `Create a confidence-boosting narrative from this memory:
${memoryText}

Context:
${conversationContext}`,
      'Write 2 supportive paragraphs in second-person voice. Plain text only.',
    ).catch(() => 'Your memory has been preserved and reframed as confidence for tomorrow.');

    const fallbackSegments: CapsuleSegment[] = [{ type: 'text', content: fallbackText }];
    fallbackSegments.push(...toUploadedMediaSegments(mediaAssets));

    return {
      title: 'My Confidence Moment',
      segments: fallbackSegments,
      actionPrompts: defaultPrompts(),
      summary: 'A preserved positive memory for confidence boosting.',
    };
  }
}

