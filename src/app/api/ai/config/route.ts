import { NextResponse } from 'next/server';
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { encrypt, decrypt } from '@/lib/whatsapp/encryption';
import { validateAiCredentials } from '@/lib/ai/validate';
import { embedTexts } from '@/lib/ai/embeddings';
import { AiError, type AiProvider } from '@/lib/ai/types';
import {
  AI_PROVIDER_DEFAULT_MODEL,
  isAiProvider,
  sanitizeCustomBaseUrl,
} from '@/lib/ai/defaults';
import { getAccountEntitlements } from '@/lib/billing/account-entitlements';
import { getPlatformGeminiApiKey, isManagedGeminiPlan } from '@/lib/ai/config';
import { normalizeBusinessProfile } from '@/lib/ai/business-profile';

function bad(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

/**
 * GET /api/ai/config
 *
 * Any member may read the config so the inbox/settings can reflect
 * whether AI is set up. The encrypted key is NEVER returned — only a
 * `has_key` flag; the settings form shows a masked placeholder.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount();
    const entitlements = await getAccountEntitlements(supabase, accountId);
    const managedByPlatform = isManagedGeminiPlan(entitlements);

    const { data, error } = await supabase
      .from('ai_configs')
      // `api_key` is selected only to derive `has_key` — it is stripped
      // out below and never returned to the client.
      .select(
        'provider, base_url, model, system_prompt, business_profile, is_active, auto_reply_enabled, handoff_agent_id, api_key, embeddings_api_key'
      )
      .eq('account_id', accountId)
      .maybeSingle();

    if (error) {
      console.error('[ai/config GET] fetch error:', error);
      return NextResponse.json(
        { error: 'Failed to load AI configuration' },
        { status: 500 }
      );
    }

    if (!data && !managedByPlatform) {
      return NextResponse.json({
        configured: false,
        managed_by_platform: false,
      });
    }

    const responseData = data ?? {
      provider: 'gemini',
      base_url: null,
      model: AI_PROVIDER_DEFAULT_MODEL.gemini,
      system_prompt: null,
      business_profile: {},
      is_active: true,
      auto_reply_enabled: false,
      handoff_agent_id: null,
      api_key: null,
      embeddings_api_key: null,
    };
    // The keys are selected only to derive the has_* flags; neither is
    // returned to the client.
    const { api_key, embeddings_api_key, ...configFields } = responseData;
    const safe = managedByPlatform
      ? {
          ...configFields,
          provider: 'gemini',
          base_url: null,
          model: AI_PROVIDER_DEFAULT_MODEL.gemini,
        }
      : configFields;
    const platformKeyAvailable = !!getPlatformGeminiApiKey();
    return NextResponse.json({
      configured: true,
      managed_by_platform: managedByPlatform,
      ...(managedByPlatform
        ? { platform_key_available: platformKeyAvailable }
        : {}),
      has_key: managedByPlatform ? platformKeyAvailable : !!api_key,
      has_embeddings_key: !!embeddings_api_key,
      ...safe,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/ai/config  (admin+)
 *
 * Upsert the account's AI config. Validates the key with the provider
 * before persisting (mirrors the WhatsApp config verifying with Meta
 * first), then stores the key AES-256-GCM-encrypted. When `api_key` is
 * omitted the existing stored key is reused (the form sends it only
 * when the user re-enters it).
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin');

    const limit = checkRateLimit(
      `ai-config:${userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') return bad('Invalid request body');

    const entitlements = await getAccountEntitlements(supabase, accountId);
    const managedByPlatform = isManagedGeminiPlan(entitlements);
    const provider = managedByPlatform
      ? 'gemini'
      : (body.provider as AiProvider);
    if (!managedByPlatform && !isAiProvider(provider)) {
      return bad('Unsupported provider');
    }
    const baseUrl =
      !managedByPlatform && provider === 'custom'
        ? sanitizeCustomBaseUrl(body.base_url)
        : null;
    if (provider === 'custom' && !baseUrl) {
      return bad('Enter a valid https base URL (e.g. https://host/v1).');
    }
    const model = managedByPlatform
      ? AI_PROVIDER_DEFAULT_MODEL.gemini
      : typeof body.model === 'string'
        ? body.model.trim()
        : '';
    if (!model) return bad('model is required');

    const systemPrompt =
      typeof body.system_prompt === 'string' && body.system_prompt.trim()
        ? body.system_prompt.trim()
        : null;
    const businessProfileProvided = 'business_profile' in body;
    const businessProfile = businessProfileProvided
      ? normalizeBusinessProfile(body.business_profile)
      : null;
    if (businessProfileProvided && !businessProfile) {
      return bad('business_profile must contain only text answers');
    }
    const isActive = body.is_active === true;
    const autoReplyEnabled = body.auto_reply_enabled === true;

    // Handoff routing target for auto-reply. A non-empty string must be a
    // member of this account (else the conversation would be assigned to a
    // stranger); an empty string / null means "leave unassigned" (the
    // shared queue). Absent → left unchanged on update below.
    const rawHandoff =
      typeof body.handoff_agent_id === 'string'
        ? body.handoff_agent_id.trim()
        : '';
    const handoffProvided = 'handoff_agent_id' in body;
    let handoffAgentId: string | null = null;
    if (rawHandoff) {
      const { data: member } = await supabase
        .from('profiles')
        .select('user_id')
        .eq('account_id', accountId)
        .eq('user_id', rawHandoff)
        .maybeSingle();
      if (!member)
        return bad('handoff_agent_id must be a member of this account');
      handoffAgentId = rawHandoff;
    }

    const rawKey = typeof body.api_key === 'string' ? body.api_key.trim() : '';
    if (managedByPlatform && rawKey) {
      return bad(
        'The Premium and Ultra Gemini key is managed by the platform.'
      );
    }

    // Embeddings key (optional, for semantic KB search): a non-empty
    // string sets/replaces it; an explicit null clears it; absent leaves
    // it unchanged. The form only sends it when the admin edits it.
    const rawEmbeddingsKey =
      typeof body.embeddings_api_key === 'string'
        ? body.embeddings_api_key.trim()
        : '';
    const clearEmbeddingsKey = body.embeddings_api_key === null;

    // Reuse the stored key when the form didn't send a fresh one.
    const { data: existing } = await supabase
      .from('ai_configs')
      .select('id, provider, model, api_key, base_url')
      .eq('account_id', accountId)
      .maybeSingle();

    let apiKeyPlain: string | null = null;
    if (!managedByPlatform) {
      if (rawKey) {
        apiKeyPlain = rawKey;
      } else if (existing?.api_key) {
        try {
          apiKeyPlain = decrypt(existing.api_key);
        } catch {
          return bad(
            'Stored API key could not be decrypted — re-enter your key.'
          );
        }
      } else {
        return bad('api_key is required');
      }
    }

    // Only spend a provider round-trip when the credentials that affect
    // reachability actually changed. A save that just flips a toggle or
    // edits the system prompt on an existing, already-validated config
    // skips the call — no wasted token/latency on the account's key.
    const credentialsChanged =
      !managedByPlatform &&
      (!existing ||
        rawKey !== '' ||
        provider !== existing.provider ||
        model !== existing.model ||
        (baseUrl ?? null) !== (existing.base_url ?? null));

    if (credentialsChanged) {
      if (!apiKeyPlain) return bad('api_key is required');
      try {
        await validateAiCredentials({
          provider,
          model,
          apiKey: apiKeyPlain,
          baseUrl,
          systemPrompt,
          isActive,
          autoReplyEnabled,
          handoffAgentId: null,
          embeddingsApiKey: null,
        });
      } catch (err) {
        if (err instanceof AiError) {
          return NextResponse.json(
            { error: err.message, code: err.code },
            { status: 400 }
          );
        }
        console.error('[ai/config POST] validation error:', err);
        return bad('Could not validate the API key with the provider.');
      }
    }

    if (
      managedByPlatform &&
      isActive &&
      autoReplyEnabled &&
      !getPlatformGeminiApiKey()
    ) {
      return NextResponse.json(
        {
          error:
            'The platform Gemini key is not configured. Automatic replies cannot be enabled yet.',
          code: 'platform_gemini_key_missing',
        },
        { status: 503 }
      );
    }

    // Validate a new embeddings key before storing (a cheap 1-input
    // embed), same "verify before save" discipline as the chat key.
    if (rawEmbeddingsKey) {
      try {
        await embedTexts(rawEmbeddingsKey, ['ping']);
      } catch (err) {
        if (err instanceof AiError) {
          return NextResponse.json(
            { error: `Embeddings key: ${err.message}`, code: err.code },
            { status: 400 }
          );
        }
        console.error('[ai/config POST] embeddings validation error:', err);
        return bad('Could not validate the embeddings key.');
      }
    }

    const encryptedKey = rawKey ? encrypt(rawKey) : null;
    const shared: Record<string, unknown> = {
      provider,
      base_url: baseUrl,
      model,
      system_prompt: systemPrompt,
      is_active: isActive,
      auto_reply_enabled: autoReplyEnabled,
    };
    if (businessProfileProvided) shared.business_profile = businessProfile;
    if (managedByPlatform) shared.api_key = null;
    // Only touch the handoff target when the form actually sent the field,
    // so a partial save (e.g. flipping a toggle) doesn't wipe it.
    if (handoffProvided) shared.handoff_agent_id = handoffAgentId;
    if (rawEmbeddingsKey) {
      shared.embeddings_api_key = encrypt(rawEmbeddingsKey);
    } else if (clearEmbeddingsKey) {
      shared.embeddings_api_key = null;
    }

    if (existing) {
      const update = { ...shared };
      if (!managedByPlatform && encryptedKey) update.api_key = encryptedKey;
      const { error: upErr } = await supabase
        .from('ai_configs')
        .update(update)
        .eq('account_id', accountId);
      if (upErr) {
        console.error('[ai/config POST] update error:', upErr);
        return NextResponse.json(
          { error: 'Failed to save AI configuration' },
          { status: 500 }
        );
      }
    } else {
      const { error: insErr } = await supabase.from('ai_configs').insert({
        account_id: accountId,
        created_by: userId,
        api_key: managedByPlatform ? null : encryptedKey,
        ...shared,
      });
      if (insErr) {
        console.error('[ai/config POST] insert error:', insErr);
        return NextResponse.json(
          { error: 'Failed to save AI configuration' },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * DELETE /api/ai/config  (admin+)
 *
 * Removes the account's AI config (turns everything off and forgets the
 * key). Also used to recover from a corrupted encrypted key.
 */
export async function DELETE() {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const entitlements = await getAccountEntitlements(supabase, accountId);
    if (isManagedGeminiPlan(entitlements)) {
      return NextResponse.json(
        { error: 'Platform-managed Gemini is included with your plan.' },
        { status: 409 }
      );
    }
    const { error } = await supabase
      .from('ai_configs')
      .delete()
      .eq('account_id', accountId);
    if (error) {
      console.error('[ai/config DELETE] error:', error);
      return NextResponse.json(
        { error: 'Failed to delete AI configuration' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
