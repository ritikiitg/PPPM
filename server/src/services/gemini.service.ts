import { GoogleGenAI } from '@google/genai';

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

let genAI: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!genAI) {
    if (!GEMINI_API_KEY) {
      throw new Error('GEMINI_API_KEY not configured');
    }
    genAI = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
  }
  return genAI;
}

/**
 * Ask clarifying questions about a user's memory to enrich the capsule.
 */
export async function converseClarify(
  memoryText: string,
  conversationHistory: { role: 'user' | 'model'; text: string }[],
): Promise<string> {
  try {
    const client = getClient();

    const systemPrompt = `You are PPPM's empathetic AI memory coach. Your job is to help users preserve their positive memories into confidence capsules.

Rules:
- Be warm, encouraging, and emotionally intelligent
- Ask 1-2 focused clarifying questions to deepen the memory
- If you have enough context (after 2+ exchanges), offer to generate the capsule
- Never be judgmental or dismissive
- Keep responses under 150 words
- Focus on emotions, sensory details, and personal growth`;

    const contents = [
      { role: 'user' as const, parts: [{ text: `My memory: ${memoryText}` }] },
      ...conversationHistory.map(m => ({
        role: m.role === 'user' ? 'user' as const : 'model' as const,
        parts: [{ text: m.text }],
      })),
    ];

    const response = await client.models.generateContent({
      model: 'gemini-2.0-flash',
      contents,
      config: {
        systemInstruction: systemPrompt,
        maxOutputTokens: 300,
        temperature: 0.8,
      },
    });

    return response.text || "That's a wonderful memory! Would you like me to craft your confidence capsule now?";
  } catch (err) {
    console.error('[GEMINI] Conversation error:', err);
    // Fallback responses when API is unavailable
    const fallbacks = [
      "That's a beautiful memory! Can you tell me more about how this moment made you feel?",
      "I can feel the emotion in your story. What would you want to tell your future self about this moment?",
      "Thank you for sharing! I have enough to create something special. Shall I generate your capsule?",
    ];
    return fallbacks[Math.min(conversationHistory.length, fallbacks.length - 1)];
  }
}

/**
 * Generate a full narrative capsule from gathered memory data.
 */
export async function generateCapsuleNarrative(
  memoryText: string,
  conversationContext: string,
  locale: string = 'en',
): Promise<{
  title: string;
  narrative: string;
  actionPrompts: string[];
  summary: string;
}> {
  try {
    const client = getClient();

    const systemPrompt = `You are PPPM's capsule generator. Create a confidence-boosting narrative from the user's memory.

Output JSON with these fields:
- title: An inspiring, short title (max 80 chars)
- narrative: A 2-3 paragraph confidence-boosting narrative (200-400 words) written in second person ("You..."). Include sensory details, emotions, and the lesson learned. Make it feel like a warm, empowering story.
- actionPrompts: Array of exactly 3 actionable prompts for tomorrow, each starting with an emoji (🎯, 📝, 💪). 1 sentence each.
- summary: One sentence summary of the capsule (for cards/previews)

Language: ${locale === 'en' ? 'English' : locale}
Tone: Warm, empowering, uplifting
Do NOT include any markdown formatting in the narrative - plain text only.`;

    const response = await client.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [
        {
          role: 'user',
          parts: [{
            text: `Generate a confidence capsule from this memory:\n\nOriginal Memory: ${memoryText}\n\nConversation Context: ${conversationContext}`,
          }],
        },
      ],
      config: {
        systemInstruction: systemPrompt,
        maxOutputTokens: 1024,
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    });

    const text = response.text || '';
    const parsed = JSON.parse(text);

    return {
      title: parsed.title || 'My Confidence Moment',
      narrative: parsed.narrative || 'Your memory has been preserved.',
      actionPrompts: parsed.actionPrompts || [
        '🎯 Take 3 deep breaths and replay this moment before your next challenge',
        '📝 Write down one thing this memory taught you about yourself',
        '💪 Share your confidence with someone who needs encouragement today',
      ],
      summary: parsed.summary || 'A preserved positive memory.',
    };
  } catch (err) {
    console.error('[GEMINI] Narrative generation error:', err);
    // Fallback when API is unavailable
    return {
      title: 'My Confidence Moment',
      narrative: `This is your memory, preserved and transformed into a confidence capsule. The moment you described reveals your strength, resilience, and capability.\n\nYou handled the situation with grace, showing that you have what it takes to overcome challenges. Remember this feeling whenever doubt creeps in.\n\nYour past victories are the blueprint for your future wins. Carry this memory with you as proof of your potential.`,
      actionPrompts: [
        '🎯 Take 3 deep breaths and replay this moment in your mind before your next challenge',
        '📝 Write down one thing this memory taught you about yourself',
        '💪 Share your confidence with someone who needs encouragement today',
      ],
      summary: 'A preserved positive memory for confidence boosting.',
    };
  }
}

/**
 * Generate optimized status phrases for processing timeline.
 * Cached for 24h per locale.
 */
const phraseCache = new Map<string, { phrases: Record<string, string>; cachedAt: number }>();

export async function getStatusPhrases(locale: string = 'en'): Promise<Record<string, string>> {
  // Check cache (24h TTL)
  const cached = phraseCache.get(locale);
  if (cached && Date.now() - cached.cachedAt < 24 * 60 * 60 * 1000) {
    return cached.phrases;
  }

  // Default English phrases
  const defaults: Record<string, string> = {
    uploading: 'Uploading your memories...',
    understanding: 'Understanding your story...',
    planning: 'Planning your narrative...',
    generating: 'Generating your capsule...',
    finalizing: 'Finalizing your experience...',
  };

  if (locale === 'en' || !GEMINI_API_KEY) {
    phraseCache.set(locale, { phrases: defaults, cachedAt: Date.now() });
    return defaults;
  }

  try {
    const client = getClient();
    const response = await client.models.generateContent({
      model: 'gemini-2.0-flash',
      contents: [{
        role: 'user',
        parts: [{
          text: `Translate these processing status messages to ${locale}. Output as JSON object with same keys:\n${JSON.stringify(defaults)}`,
        }],
      }],
      config: {
        maxOutputTokens: 200,
        temperature: 0.3,
        responseMimeType: 'application/json',
      },
    });

    const phrases = JSON.parse(response.text || '{}');
    phraseCache.set(locale, { phrases: { ...defaults, ...phrases }, cachedAt: Date.now() });
    return phrases;
  } catch {
    phraseCache.set(locale, { phrases: defaults, cachedAt: Date.now() });
    return defaults;
  }
}
