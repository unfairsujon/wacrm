import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { accountHasFeature } from '@/lib/billing/account-entitlements';
import { getPlatformGeminiApiKey } from '@/lib/ai/config';
import { createGeminiLiveTranscriptionToken } from '@/lib/ai/live-transcription';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { AiError } from '@/lib/ai/types';

export async function POST() {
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

    const token = await createGeminiLiveTranscriptionToken(apiKey);
    return NextResponse.json({ token });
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
