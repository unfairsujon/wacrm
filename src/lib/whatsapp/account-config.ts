import type { SupabaseClient } from '@supabase/supabase-js';

export async function getWhatsAppConfigForAccount(
  db: SupabaseClient,
  accountId: string,
  conversationId?: string,
) {
  let phoneNumberId: string | null = null;

  if (conversationId) {
    const { data: conversation, error: conversationError } = await db
      .from('conversations')
      .select('whatsapp_phone_number_id')
      .eq('id', conversationId)
      .eq('account_id', accountId)
      .maybeSingle();

    if (conversationError) return { data: null, error: conversationError };
    if (!conversation) return { data: null, error: null };
    phoneNumberId = conversation.whatsapp_phone_number_id;
  }

  let query = db
    .from('whatsapp_config')
    .select('*')
    .eq('account_id', accountId);

  if (phoneNumberId) {
    query = query.eq('phone_number_id', phoneNumberId);
  } else {
    query = query.order('created_at', { ascending: true }).limit(1);
  }

  return query.maybeSingle();
}
