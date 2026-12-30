import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlanFeatureKey } from '@/lib/billing/feature-catalog';

// decrypt is identity in tests so we don't depend on real ciphertext.
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => `plain:${v}`,
}));

vi.mock('@/lib/billing/account-entitlements', () => ({
  getAccountEntitlements: vi.fn(),
}));

import { loadAiConfig } from './config';
import { getAccountEntitlements } from '@/lib/billing/account-entitlements';

const mockEntitlements = vi.mocked(getAccountEntitlements);

function dbReturning(row: Record<string, unknown> | null): SupabaseClient {
  const chain = {
    from: () => chain,
    select: () => chain,
    eq: () => chain,
    maybeSingle: () => Promise.resolve({ data: row, error: null }),
  };
  return chain as unknown as SupabaseClient;
}

const ROW = {
  provider: 'openai',
  model: 'gpt-x',
  api_key: 'enc-key',
  system_prompt: null,
  is_active: false,
  auto_reply_enabled: false,
  embeddings_api_key: null,
};

function setEntitlements(planSlug: string, features: PlanFeatureKey[]) {
  mockEntitlements.mockResolvedValue({
    planSlug,
    planName: planSlug,
    features,
    billingAccess: {
      hasActiveAccess: true,
      trialEndsAt: null,
      subscriptionActiveUntil: null,
      isBanned: false,
      isPaused: false,
    },
  });
}

beforeEach(() => {
  setEntitlements('standard', ['ai']);
  vi.stubEnv('GEMINI_API_KEY', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('loadAiConfig requireActive', () => {
  it('returns null for an inactive config by default', async () => {
    expect(await loadAiConfig(dbReturning(ROW), 'acct')).toBeNull();
  });

  it('returns the config when requireActive is false (Playground path)', async () => {
    const config = await loadAiConfig(dbReturning(ROW), 'acct', {
      requireActive: false,
    });
    expect(config).not.toBeNull();
    expect(config!.provider).toBe('openai');
    expect(config!.apiKey).toBe('plain:enc-key');
  });

  it('returns null when there is no row', async () => {
    expect(
      await loadAiConfig(dbReturning(null), 'acct', { requireActive: false })
    ).toBeNull();
  });

  it('uses the server Gemini key for an entitled Premium account without a saved config', async () => {
    setEntitlements('premium', ['ai']);
    vi.stubEnv('GEMINI_API_KEY', 'server-only-key');

    const config = await loadAiConfig(dbReturning(null), 'acct');

    expect(config).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      apiKey: 'server-only-key',
      managedByPlatform: true,
      isActive: true,
      autoReplyEnabled: false,
    });
  });

  it('uses the platform key and fixed Gemini model instead of a stored BYO key for Ultra', async () => {
    setEntitlements('ultra', ['ai']);
    vi.stubEnv('GEMINI_API_KEY', 'server-only-key');

    const config = await loadAiConfig(
      dbReturning({
        ...ROW,
        is_active: true,
        system_prompt: 'Business context',
      }),
      'acct'
    );

    expect(config).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      apiKey: 'server-only-key',
      managedByPlatform: true,
      systemPrompt: 'Business context',
    });
  });

  it('does not make the managed key available when the AI entitlement is disabled', async () => {
    setEntitlements('premium', []);
    vi.stubEnv('GEMINI_API_KEY', 'server-only-key');

    expect(await loadAiConfig(dbReturning(ROW), 'acct')).toBeNull();
  });

  it('reports a missing platform secret explicitly', async () => {
    setEntitlements('premium', ['ai']);

    await expect(loadAiConfig(dbReturning(null), 'acct')).rejects.toMatchObject(
      {
        code: 'platform_gemini_key_missing',
        status: 503,
      }
    );
  });
});
