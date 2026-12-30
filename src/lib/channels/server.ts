import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';
import { checkAccountMessagingAccess } from '@/lib/billing/account-access';
import type { ChannelPlatform } from '@/types';
import type { ChannelInboundEvent } from './events';

export interface StoredChannelConnection {
  id: string;
  account_id: string;
  user_id: string;
  platform: ChannelPlatform;
  external_account_id: string;
  display_name: string;
  access_token_encrypted: string;
  webhook_secret_encrypted: string | null;
  status: 'connected' | 'disconnected';
  metadata: Record<string, unknown>;
}

export interface PersistedChannelInbound {
  conversationId: string;
  contactId: string;
  messageId: string;
  createdAt: string;
  isNew: boolean;
  isFirstInboundMessage: boolean;
}

let adminClient: SupabaseClient | null = null;

export function getChannelAdminClient(): SupabaseClient {
  if (!adminClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceRoleKey) {
      throw new Error('Supabase service credentials are not configured');
    }
    adminClient = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return adminClient;
}

export function encryptChannelSecret(secret: string): string {
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY is not configured');
  }
  return encrypt(secret);
}

export function decryptChannelSecret(secret: string): string {
  if (!process.env.ENCRYPTION_KEY) {
    throw new Error('ENCRYPTION_KEY is not configured');
  }
  return decrypt(secret);
}

export async function findChannelConnections(
  platform: ChannelPlatform,
  externalAccountId: string
): Promise<StoredChannelConnection[]> {
  const { data, error } = await getChannelAdminClient()
    .from('channel_connections')
    .select(
      'id, account_id, user_id, platform, external_account_id, display_name, access_token_encrypted, webhook_secret_encrypted, status, metadata'
    )
    .eq('platform', platform)
    .eq('external_account_id', externalAccountId)
    .eq('status', 'connected')
    .order('created_at', { ascending: true });

  if (error)
    throw new Error(`Could not load channel connection: ${error.message}`);
  return (data ?? []) as StoredChannelConnection[];
}

export async function persistChannelInboundEvent(
  connection: StoredChannelConnection,
  event: ChannelInboundEvent
): Promise<PersistedChannelInbound> {
  const db = getChannelAdminClient();
  const { data: contactId, error: contactError } = await db.rpc(
    'upsert_channel_contact',
    {
      p_account_id: connection.account_id,
      p_user_id: connection.user_id,
      p_channel_connection_id: connection.id,
      p_external_user_id: event.externalPeerId,
      p_display_name: event.displayName,
      p_username: event.username ?? null,
    }
  );

  if (contactError || typeof contactId !== 'string') {
    throw new Error(
      `Could not resolve channel contact: ${contactError?.message ?? 'invalid contact id'}`
    );
  }

  let conversation = await findChannelConversation(db, connection, event);
  if (!conversation) {
    const { data, error } = await db
      .from('conversations')
      .insert({
        account_id: connection.account_id,
        user_id: connection.user_id,
        contact_id: contactId,
        channel: connection.platform,
        channel_connection_id: connection.id,
        external_peer_id: event.externalPeerId,
        external_thread_id: event.externalThreadId ?? null,
        thread_type: event.threadType,
        channel_context: event.context,
        status: 'open',
        unread_count: 0,
      })
      .select('id, unread_count')
      .single();

    if (error?.code === '23505') {
      conversation = await findChannelConversation(db, connection, event);
    } else if (error || !data) {
      throw new Error(
        `Could not create channel conversation: ${error?.message ?? 'no row returned'}`
      );
    } else {
      conversation = data as { id: string; unread_count: number };
    }
  }

  if (!conversation) {
    throw new Error('Could not resolve channel conversation');
  }

  const { data: existingMessage, error: existingError } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', conversation.id)
    .eq('external_message_id', event.externalMessageId)
    .maybeSingle();

  if (existingError) {
    throw new Error(
      `Could not check channel message: ${existingError.message}`
    );
  }
  if (existingMessage) {
    return {
      conversationId: conversation.id,
      contactId,
      messageId: existingMessage.id,
      createdAt: event.occurredAt,
      isNew: false,
      isFirstInboundMessage: false,
    };
  }

  const { count: priorInboundCount, error: countError } = await db
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('conversation_id', conversation.id)
    .eq('sender_type', 'customer');
  if (countError) {
    console.error(
      '[channels] prior inbound count failed:',
      countError.message
    );
  }
  const isFirstInboundMessage =
    !countError && priorInboundCount === 0;

  const { data: insertedMessage, error: messageError } = await db
    .from('messages')
    .insert({
      conversation_id: conversation.id,
      sender_type: 'customer',
      content_type: event.contentType,
      content_text: event.text,
      media_url: event.mediaUrl ?? null,
      external_message_id: event.externalMessageId,
      status: 'delivered',
      created_at: event.occurredAt,
    })
    .select('id')
    .single();
  if (messageError?.code === '23505') {
    const { data: duplicate, error: duplicateError } = await db
      .from('messages')
      .select('id')
      .eq('conversation_id', conversation.id)
      .eq('external_message_id', event.externalMessageId)
      .maybeSingle();
    if (duplicateError || !duplicate) {
      throw new Error(
        `Could not resolve duplicate channel message: ${duplicateError?.message ?? 'message not found'}`
      );
    }
    return {
      conversationId: conversation.id,
      contactId,
      messageId: duplicate.id,
      createdAt: event.occurredAt,
      isNew: false,
      isFirstInboundMessage: false,
    };
  }
  if (messageError || !insertedMessage) {
    throw new Error(
      `Could not save channel message: ${messageError?.message ?? 'no row returned'}`
    );
  }

  const { error: updateError } = await db
    .from('conversations')
    .update({
      last_message_text: event.text,
      last_message_at: event.occurredAt,
      unread_count: (conversation.unread_count ?? 0) + 1,
      status: 'open',
      channel_context: event.context,
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversation.id);

  if (updateError) {
    throw new Error(
      `Could not update channel conversation: ${updateError.message}`
    );
  }

  return {
    conversationId: conversation.id,
    contactId,
    messageId: insertedMessage.id,
    createdAt: event.occurredAt,
    isNew: true,
    isFirstInboundMessage,
  };
}

async function findChannelConversation(
  db: SupabaseClient,
  connection: StoredChannelConnection,
  event: ChannelInboundEvent
): Promise<{ id: string; unread_count: number } | null> {
  let query = db
    .from('conversations')
    .select('id, unread_count')
    .eq('account_id', connection.account_id)
    .eq('channel_connection_id', connection.id)
    .eq('external_peer_id', event.externalPeerId)
    .eq('thread_type', event.threadType);

  query = event.externalThreadId
    ? query.eq('external_thread_id', event.externalThreadId)
    : query.is('external_thread_id', null);

  const { data, error } = await query.maybeSingle();
  if (error)
    throw new Error(`Could not find channel conversation: ${error.message}`);
  return data as { id: string; unread_count: number } | null;
}

export async function sendChannelText(params: {
  connection: StoredChannelConnection;
  peerId: string;
  threadType: 'message' | 'comment';
  threadId: string | null;
  text: string;
}): Promise<string> {
  const token = decryptChannelSecret(params.connection.access_token_encrypted);
  if (params.connection.platform === 'telegram') {
    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: params.peerId, text: params.text }),
        signal: AbortSignal.timeout(15_000),
      }
    );
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      result?: { message_id?: number };
    } | null;
    const messageId = payload?.result?.message_id;
    if (!response.ok || payload?.ok !== true || messageId === undefined) {
      throw new Error('Telegram did not accept the reply');
    }
    return String(messageId);
  }

  const version = process.env.META_GRAPH_VERSION || 'v23.0';
  const target =
    params.threadType === 'comment'
      ? params.connection.platform === 'instagram'
        ? `${params.threadId}/replies`
        : `${params.threadId}/comments`
      : `${params.connection.external_account_id}/messages`;
  if (params.threadType === 'comment' && !params.threadId) {
    throw new Error('Comment thread is missing its provider comment id');
  }

  const response = await fetch(
    `https://graph.facebook.com/${version}/${target}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type':
          params.threadType === 'comment'
            ? 'application/x-www-form-urlencoded'
            : 'application/json',
      },
      body:
        params.threadType === 'comment'
          ? new URLSearchParams({ message: params.text }).toString()
          : JSON.stringify({
              recipient: { id: params.peerId },
              message: { text: params.text },
            }),
      signal: AbortSignal.timeout(15_000),
    }
  );
  const payload = (await response.json().catch(() => null)) as {
    message_id?: string;
    id?: string;
    error?: { message?: string };
  } | null;
  const messageId = payload?.message_id ?? payload?.id;
  if (!response.ok || !messageId) {
    throw new Error('Meta did not accept the reply');
  }
  return messageId;
}

export async function sendChannelBotText(params: {
  accountId: string;
  conversationId: string;
  text: string;
}): Promise<{ externalMessageId: string }> {
  return sendAndPersistChannelBotText({ ...params, aiGenerated: false });
}

export async function sendChannelAiReply(params: {
  accountId: string;
  conversationId: string;
  text: string;
}): Promise<void> {
  await sendAndPersistChannelBotText({
    ...params,
    aiGenerated: true,
    directMessageOnly: true,
  });
}

async function sendAndPersistChannelBotText(params: {
  accountId: string;
  conversationId: string;
  text: string;
  aiGenerated: boolean;
  directMessageOnly?: boolean;
}): Promise<{ externalMessageId: string }> {
  const db = getChannelAdminClient();
  const { data: conversation, error: conversationError } = await db
    .from('conversations')
    .select(
      'id, channel, channel_connection_id, external_peer_id, external_thread_id, thread_type'
    )
    .eq('id', params.conversationId)
    .eq('account_id', params.accountId)
    .maybeSingle();

  if (conversationError) {
    throw new Error(
      `Could not load AI reply conversation: ${conversationError.message}`
    );
  }
  if (
    !conversation ||
    !['facebook', 'instagram', 'telegram'].includes(conversation.channel)
  ) {
    throw new Error('Omnichannel conversation not found');
  }
  const threadType = conversation.thread_type ?? 'message';
  if (params.directMessageOnly && threadType !== 'message') {
    throw new Error('AI replies are only enabled for direct messages');
  }
  if (!conversation.channel_connection_id || !conversation.external_peer_id) {
    throw new Error('Channel conversation has no active connection');
  }
  const maxLength = conversation.channel === 'telegram' ? 4096 : 2000;
  if (!params.text.trim() || Array.from(params.text).length > maxLength) {
    throw new Error(`Channel reply must contain 1–${maxLength} characters`);
  }

  const access = await checkAccountMessagingAccess(db, params.accountId);
  if (!access.allowed) throw new Error(access.message);

  const { data: connection, error: connectionError } = await db
    .from('channel_connections')
    .select(
      'id, account_id, user_id, platform, external_account_id, display_name, access_token_encrypted, webhook_secret_encrypted, status, metadata'
    )
    .eq('id', conversation.channel_connection_id)
    .eq('account_id', params.accountId)
    .eq('platform', conversation.channel)
    .eq('status', 'connected')
    .maybeSingle();

  if (connectionError) {
    throw new Error(
      `Could not load AI reply channel: ${connectionError.message}`
    );
  }
  if (!connection) {
    throw new Error('AI reply channel is disconnected');
  }

  const externalMessageId = await sendChannelText({
    connection: connection as StoredChannelConnection,
    peerId: conversation.external_peer_id,
    threadType,
    threadId: conversation.external_thread_id,
    text: params.text,
  });

  const { error: messageError } = await db.from('messages').insert({
    conversation_id: conversation.id,
    sender_type: 'bot',
    content_type: 'text',
    content_text: params.text,
    external_message_id: externalMessageId,
    status: 'sent',
    ai_generated: params.aiGenerated,
  });
  if (messageError) {
    throw new Error(
      `Channel reply sent but could not be saved: ${messageError.message}`
    );
  }

  const { error: updateError } = await db
    .from('conversations')
    .update({
      last_message_text: params.text,
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', conversation.id)
    .eq('account_id', params.accountId);
  if (updateError) {
    throw new Error(
      `Channel reply sent but conversation preview failed: ${updateError.message}`
    );
  }
  return { externalMessageId };
}
