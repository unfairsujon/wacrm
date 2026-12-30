import type { SupabaseClient } from '@supabase/supabase-js';
import { getAccountEntitlements } from '@/lib/billing/account-entitlements';
import { decrypt } from '@/lib/whatsapp/encryption';
import { AI_PROVIDER_DEFAULT_MODEL } from './defaults';
import { AiError, type AiConfig, type AiProvider } from './types';

interface AiConfigRow {
  provider: AiProvider;
  base_url: string | null;
  model: string;
  api_key: string | null;
  system_prompt: string | null;
  is_active: boolean;
  auto_reply_enabled: boolean;
  handoff_agent_id: string | null;
  embeddings_api_key: string | null;
}

const CONFIG_COLUMNS =
  'provider, base_url, model, api_key, system_prompt, is_active, auto_reply_enabled, handoff_agent_id, embeddings_api_key';

export function isManagedGeminiPlan(entitlements: {
  planSlug: string | null;
  features: readonly string[];
}): boolean {
  return (
    (entitlements.planSlug === 'premium' ||
      entitlements.planSlug === 'ultra') &&
    entitlements.features.includes('ai')
  );
}

export function getPlatformGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key || null;
}

function decryptEmbeddingsKey(
  encryptedKey: string | null,
  accountId: string
): string | null {
  if (!encryptedKey) return null;
  try {
    return decrypt(encryptedKey);
  } catch {
    console.error(
      `[ai config] embeddings key for account ${accountId} could not be decrypted — check ENCRYPTION_KEY; semantic search is disabled until it is re-entered.`
    );
    return null;
  }
}

/**
 * Load and resolve the account's AI config for *use* (draft or
 * auto-reply). Returns `null` when there's no row or the master switch
 * (`is_active`) is off — both mean "AI is not available", which callers
 * treat identically. Premium and Ultra use the platform Gemini key;
 * other AI-enabled plans continue to use their encrypted BYO key.
 *
 * Works with any client: pass the RLS-scoped SSR client from a
 * dashboard route, or the service-role admin client from the webhook.
 */
export async function loadAiConfig(
  db: SupabaseClient,
  accountId: string,
  opts: { requireActive?: boolean } = {}
): Promise<AiConfig | null> {
  const { requireActive = true } = opts;
  const entitlements = await getAccountEntitlements(db, accountId);
  if (!entitlements.features.includes('ai')) return null;

  const { data, error } = await db
    .from('ai_configs')
    .select(CONFIG_COLUMNS)
    .eq('account_id', accountId)
    .maybeSingle();

  if (error) throw error;
  const row = data as AiConfigRow | null;

  if (isManagedGeminiPlan(entitlements)) {
    if (requireActive && row && !row.is_active) return null;

    const apiKey = getPlatformGeminiApiKey();
    if (!apiKey) {
      throw new AiError(
        'The platform Gemini key is not configured. Please contact support.',
        { code: 'platform_gemini_key_missing', status: 503 }
      );
    }

    return {
      provider: 'gemini',
      model: AI_PROVIDER_DEFAULT_MODEL.gemini,
      apiKey,
      managedByPlatform: true,
      baseUrl: null,
      systemPrompt: row?.system_prompt ?? null,
      isActive: row?.is_active ?? true,
      autoReplyEnabled: row?.auto_reply_enabled ?? false,
      handoffAgentId: row?.handoff_agent_id ?? null,
      embeddingsApiKey: decryptEmbeddingsKey(
        row?.embeddings_api_key ?? null,
        accountId
      ),
    };
  }

  if (!row) return null;
  // The Playground passes requireActive:false so an admin can test the
  // agent before flipping the master switch on.
  if (requireActive && !row.is_active) return null;
  // A missing BYO key means the account has not completed setup.
  if (!row.api_key) return null;

  // The embeddings key is optional and independent of the chat key —
  // a corrupt/undecryptable one should downgrade to lexical KB, not
  // take down draft/auto-reply, so decrypt failures are swallowed here.
  return {
    provider: row.provider,
    model: row.model,
    apiKey: decrypt(row.api_key),
    baseUrl: row.base_url,
    systemPrompt: row.system_prompt,
    isActive: row.is_active,
    autoReplyEnabled: row.auto_reply_enabled,
    handoffAgentId: row.handoff_agent_id,
    embeddingsApiKey: decryptEmbeddingsKey(row.embeddings_api_key, accountId),
  };
}

/**
 * Load + decrypt just the embeddings key, independent of `is_active`.
 * Used by the knowledge-base ingest routes so the KB gets embedded (and
 * semantic search works) whenever an embeddings key is present, even if
 * the assistant's master switch is currently off.
 *
 * Returns `{ key, corrupt }`: `key` is null when there's no key OR it
 * can't be decrypted; `corrupt` distinguishes those cases so callers can
 * warn ("a key is set but unusable") rather than silently indexing
 * lexical-only and reporting success.
 */
export async function loadEmbeddingsKey(
  db: SupabaseClient,
  accountId: string
): Promise<{ key: string | null; corrupt: boolean }> {
  const { data, error } = await db
    .from('ai_configs')
    .select('embeddings_api_key')
    .eq('account_id', accountId)
    .maybeSingle();
  if (error || !data?.embeddings_api_key) return { key: null, corrupt: false };
  try {
    return { key: decrypt(data.embeddings_api_key), corrupt: false };
  } catch {
    console.error(
      `[ai config] embeddings key for account ${accountId} could not be decrypted — check ENCRYPTION_KEY.`
    );
    return { key: null, corrupt: true };
  }
}
