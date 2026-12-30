import { after, NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { accountHasFeature } from '@/lib/billing/account-entitlements';
import { getPlatformGeminiApiKey } from '@/lib/ai/config';
import { AI_PROVIDER_DEFAULT_MODEL } from '@/lib/ai/defaults';
import { transcribeGeminiAudio } from '@/lib/ai/providers/gemini';
import { logAiUsage } from '@/lib/ai/usage';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { AiError } from '@/lib/ai/types';

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const AUDIO_MIME_TYPES = new Set([
  'audio/aac',
  'audio/flac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
]);

class PayloadTooLargeError extends Error {}

async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel().catch((error) => {
        console.error(
          '[ai/transcribe] request body cancellation failed:',
          error
        );
      });
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }

  const body = new Uint8Array(new ArrayBuffer(totalBytes));
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    if (!(await accountHasFeature(supabase, accountId, 'ai'))) {
      return NextResponse.json(
        { error: 'AI features are not included in your package.' },
        { status: 402 }
      );
    }

    const userLimit = checkRateLimit(
      `ai-transcribe:${userId}`,
      RATE_LIMITS.aiTranscription
    );
    if (!userLimit.success) return rateLimitResponse(userLimit);

    const accountLimit = checkRateLimit(
      `ai-transcribe-acct:${accountId}`,
      RATE_LIMITS.aiTranscriptionAccount
    );
    if (!accountLimit.success) return rateLimitResponse(accountLimit);

    const contentLength = Number(request.headers.get('content-length'));
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_AUDIO_BYTES + 64_000
    ) {
      return NextResponse.json(
        { error: 'Voice recording is too large. Keep it under 8 MB.' },
        { status: 413 }
      );
    }

    let requestBody: Uint8Array<ArrayBuffer>;
    try {
      requestBody = await readBoundedBody(request, MAX_AUDIO_BYTES + 64_000);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return NextResponse.json(
          { error: 'Voice recording is too large. Keep it under 8 MB.' },
          { status: 413 }
        );
      }
      throw error;
    }

    let formData: FormData;
    try {
      formData = await new Request(request.url, {
        method: request.method,
        headers: request.headers,
        body: requestBody,
      }).formData();
    } catch {
      return NextResponse.json(
        { error: 'A valid voice recording is required.' },
        { status: 400 }
      );
    }
    const audio = formData.get('audio');
    if (!(audio instanceof File) || audio.size === 0) {
      return NextResponse.json(
        { error: 'A voice recording is required.' },
        { status: 400 }
      );
    }
    if (audio.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: 'Voice recording is too large. Keep it under 8 MB.' },
        { status: 413 }
      );
    }

    const mimeType = audio.type.split(';', 1)[0].toLowerCase();
    if (!AUDIO_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: 'This audio format is not supported.' },
        { status: 415 }
      );
    }

    const apiKey = getPlatformGeminiApiKey();
    if (!apiKey) {
      return NextResponse.json(
        {
          error: 'Gemini transcription is not configured.',
          code: 'gemini_key_missing',
        },
        { status: 503 }
      );
    }

    const model = AI_PROVIDER_DEFAULT_MODEL.gemini;
    const result = await transcribeGeminiAudio({
      apiKey,
      model,
      mimeType,
      audio: new Uint8Array(await audio.arrayBuffer()),
    });

    after(async () => {
      try {
        await logAiUsage(supabaseAdmin(), {
          accountId,
          conversationId: null,
          mode: 'transcription',
          provider: 'gemini',
          model,
          usage: result.usage,
        });
      } catch (error) {
        console.error('[ai/transcribe] usage logging skipped:', error);
      }
    });

    return NextResponse.json({ text: result.text });
  } catch (error) {
    if (error instanceof AiError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    return toErrorResponse(error);
  }
}
