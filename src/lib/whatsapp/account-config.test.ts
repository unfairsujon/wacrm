import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getWhatsAppConfigForAccount } from './account-config';

function makeDb(
  configs: Array<{ phone_number_id: string; created_at: string }>,
  conversationPhoneNumberId?: string | null,
) {
  let table = '';
  let selectedPhoneNumberId: string | null = null;
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: (column: string, value: string) => {
      if (table === 'whatsapp_config' && column === 'phone_number_id') {
        selectedPhoneNumberId = value;
      }
      return builder;
    },
    order: () => builder,
    limit: () => builder,
    maybeSingle: async () => {
      if (table === 'conversations') {
        return {
          data: { whatsapp_phone_number_id: conversationPhoneNumberId ?? null },
          error: null,
        };
      }
      const selected = selectedPhoneNumberId
        ? configs.find((config) => config.phone_number_id === selectedPhoneNumberId)
        : [...configs].sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
      return { data: selected ?? null, error: null };
    },
  };
  return {
    db: {
      from: (nextTable: string) => {
        table = nextTable;
        return builder;
      },
    } as unknown as SupabaseClient,
    getSelectedPhoneNumberId: () => selectedPhoneNumberId,
  };
}

describe('getWhatsAppConfigForAccount', () => {
  const configs = [
    { phone_number_id: 'pn-old', created_at: '2026-01-01' },
    { phone_number_id: 'pn-current', created_at: '2026-02-01' },
  ];

  it('selects the WhatsApp number assigned to a conversation', async () => {
    const { db, getSelectedPhoneNumberId } = makeDb(configs, 'pn-current');
    const { data } = await getWhatsAppConfigForAccount(db, 'account-1', 'conversation-1');
    expect(data?.phone_number_id).toBe('pn-current');
    expect(getSelectedPhoneNumberId()).toBe('pn-current');
  });

  it('uses the oldest connected number for legacy conversations', async () => {
    const { db } = makeDb(configs, null);
    const { data } = await getWhatsAppConfigForAccount(db, 'account-1', 'conversation-1');
    expect(data?.phone_number_id).toBe('pn-old');
  });
});
