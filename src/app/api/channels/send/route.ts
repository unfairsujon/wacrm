import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { checkAccountMessagingAccess } from '@/lib/billing/account-access';
import {
  getChannelAdminClient,
  sendChannelText,
  type StoredChannelConnection,
} from '@/lib/channels/server';

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');
    const limit = checkRateLimit(`channel-send:${userId}`, RATE_LIMITS.send);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as {
      conversation_id?: unknown;
      content_text?: unknown;
    } | null;
    if (!body || typeof body.conversation_id !== 'string') {
      return NextResponse.json(
        { error: 'conversation_id is required' },
        { status: 400 }
      );
    }
    const text =
      typeof body.content_text === 'string' ? body.content_text.trim() : '';
    if (!text || Array.from(text).length > 4096) {
      return NextResponse.json(
        { error: 'Reply text must contain 1–4096 characters' },
        { status: 400 }
      );
    }

    const access = await checkAccountMessagingAccess(supabase, accountId);
    if (!access.allowed) {
      return NextResponse.json(
        { error: access.message },
        { status: access.statusCode }
      );
    }

    const { data: conversation, error: conversationError } = await supabase
      .from('conversations')
      .select(
        'id, channel, channel_connection_id, external_peer_id, external_thread_id, thread_type'
      )
      .eq('id', body.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (conversationError) {
      console.error(
        '[channels] conversation lookup failed:',
        conversationError.message
      );
      return NextResponse.json(
        { error: 'Could not load conversation' },
        { status: 500 }
      );
    }
    if (!conversation || conversation.channel === 'whatsapp') {
      return NextResponse.json(
        { error: 'Omnichannel conversation not found' },
        { status: 404 }
      );
    }
    if (!conversation.channel_connection_id || !conversation.external_peer_id) {
      return NextResponse.json(
        { error: 'This conversation has no active channel connection' },
        { status: 409 }
      );
    }

    const { data: connection, error: connectionError } =
      await getChannelAdminClient()
        .from('channel_connections')
        .select(
          'id, account_id, user_id, platform, external_account_id, display_name, access_token_encrypted, webhook_secret_encrypted, status, metadata'
        )
        .eq('id', conversation.channel_connection_id)
        .eq('account_id', accountId)
        .eq('platform', conversation.channel)
        .eq('status', 'connected')
        .maybeSingle();

    if (connectionError) {
      console.error(
        '[channels] send connection lookup failed:',
        connectionError.message
      );
      return NextResponse.json(
        { error: 'Could not load channel connection' },
        { status: 500 }
      );
    }
    if (!connection) {
      return NextResponse.json(
        { error: 'This channel is disconnected. Reconnect it in Settings.' },
        { status: 409 }
      );
    }
    const maxLength = conversation.channel === 'telegram' ? 4096 : 2000;
    if (Array.from(text).length > maxLength) {
      return NextResponse.json(
        {
          error: `This channel allows up to ${maxLength} characters per message`,
        },
        { status: 400 }
      );
    }

    let externalMessageId: string;
    try {
      externalMessageId = await sendChannelText({
        connection: connection as StoredChannelConnection,
        peerId: conversation.external_peer_id,
        threadType: conversation.thread_type ?? 'message',
        threadId: conversation.external_thread_id,
        text,
      });
    } catch (providerError) {
      const reason =
        providerError instanceof Error
          ? providerError.message
          : 'The provider rejected this reply';
      console.warn('[channels] provider rejected reply:', reason);
      return NextResponse.json(
        {
          error:
            reason === 'Telegram did not accept the reply' ||
            reason === 'Meta did not accept the reply'
              ? reason
              : 'The channel could not send this reply. Check the provider reply window and permissions.',
        },
        { status: 502 }
      );
    }

    const db = getChannelAdminClient();
    const { data: message, error: messageError } = await db
      .from('messages')
      .insert({
        conversation_id: conversation.id,
        sender_type: 'agent',
        sender_id: userId,
        content_type: 'text',
        content_text: text,
        external_message_id: externalMessageId,
        status: 'sent',
      })
      .select('id')
      .single();

    if (messageError || !message) {
      console.error(
        '[channels] sent reply could not be persisted:',
        messageError?.message ?? 'no row returned'
      );
      return NextResponse.json(
        { error: 'Reply was sent, but could not be saved to the inbox' },
        { status: 500 }
      );
    }

    const { error: updateError } = await db
      .from('conversations')
      .update({
        last_message_text: text,
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversation.id)
      .eq('account_id', accountId);

    if (updateError) {
      console.error(
        '[channels] sent reply preview update failed:',
        updateError.message
      );
      return NextResponse.json(
        {
          error:
            'Reply was sent, but the conversation preview could not be updated',
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message_id: message.id,
      external_message_id: externalMessageId,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
