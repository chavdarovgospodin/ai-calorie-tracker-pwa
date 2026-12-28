import 'server-only';
import { GoogleGenAI, type ContentListUnion } from '@google/genai';
import { z } from 'zod';

/** Single source of truth for the model used by every AI route. */
export const GEMINI_MODEL = 'gemini-3.8-flash';

/** Must stay below the route's `maxDuration` (30s) so we can still answer the client. */
const GEMINI_TIMEOUT_MS = 25_000;

let client: GoogleGenAI | null = null;
function getClient(): GoogleGenAI {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  return client;
}

export type GeminiJsonResult<T> =
  { ok: true; data: T } | { ok: false; reason: 'timeout' | 'parse' };

/**
 * Calls Gemini in JSON mode, constrained by the JSON Schema derived from `schema`,
 * and validates the answer with the same zod schema (defence in depth).
 * The request is cancelled via AbortController on timeout — not just raced.
 */
export async function generateJson<S extends z.ZodType>(
  contents: ContentListUnion,
  schema: S,
): Promise<GeminiJsonResult<z.infer<S>>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  let text: string;
  try {
    const response = await getClient().models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: z.toJSONSchema(schema),
        abortSignal: controller.signal,
      },
    });
    text = response.text?.trim() ?? '';
  } catch (e) {
    if (controller.signal.aborted) return { ok: false, reason: 'timeout' };
    throw e;
  } finally {
    clearTimeout(timer);
  }

  // JSON mode should return bare JSON; strip fences / surrounding text just in case.
  const match = text.replace(/```json\n?|\n?```/g, '').match(/\{[\s\S]*\}/);
  if (!match) {
    console.error('No JSON object in Gemini response:', text.slice(0, 200));
    return { ok: false, reason: 'parse' };
  }
  try {
    return { ok: true, data: schema.parse(JSON.parse(match[0])) };
  } catch (e) {
    console.error(
      'Gemini JSON parse/validation error:',
      e,
      match[0].slice(0, 200),
    );
    return { ok: false, reason: 'parse' };
  }
}
