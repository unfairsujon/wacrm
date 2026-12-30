import { runAutomationsForTrigger } from '@/lib/automations/engine';
import { dispatchInboundToFlows } from '@/lib/flows/engine';
import type { AutomationTriggerType } from '@/types';
import { sendInboundMessagePushes } from '@/lib/notifications/push';
import {
  enqueueDelayedAiReply,
} from '@/lib/ai/reply-queue';
import type { ChannelInboundEvent } from './events';
import {
  getChannelAdminClient,
  type PersistedChannelInbound,
  type StoredChannelConnection,
} from './server';

export async function dispatchPersistedChannelInbound(params: {
  connection: StoredChannelConnection;
  event: ChannelInboundEvent;
  persisted: PersistedChannelInbound;
}): Promise<string | null> {
  const { connection, event, persisted } = params;
  if (!persisted.isNew) return null;

  await sendInboundMessagePushes(
    getChannelAdminClient(),
    connection.account_id,
    { conversationId: persisted.conversationId }
  ).catch((error) =>
    console.error('[push] channel inbound notification failed:', error)
  );

  let flowConsumed = false;
  if (event.threadType === 'message' && event.contentType === 'text') {
    const flow = await dispatchInboundToFlows({
      accountId: connection.account_id,
      userId: connection.user_id,
      contactId: persisted.contactId,
      conversationId: persisted.conversationId,
      isFirstInboundMessage: persisted.isFirstInboundMessage,
      message: {
        kind: 'text',
        text: event.text,
        meta_message_id: event.externalMessageId,
      },
    });
    flowConsumed = flow.consumed;
  }

  const triggerTypes: AutomationTriggerType[] = [];
  if (persisted.isFirstInboundMessage) {
    triggerTypes.push('first_inbound_message');
  }
  if (!flowConsumed) {
    triggerTypes.push('new_message_received', 'keyword_match');
  }
  await Promise.all(
    triggerTypes.map((triggerType) =>
      runAutomationsForTrigger({
        accountId: connection.account_id,
        triggerType,
        contactId: persisted.contactId,
        context: {
          message_text: event.text,
          conversation_id: persisted.conversationId,
          channel_platform: event.platform,
          thread_type: event.threadType,
        },
      })
    )
  );

  const privateTelegramMessage =
    event.platform !== 'telegram' || event.context.chatType === 'private';
  if (
    flowConsumed ||
    event.threadType !== 'message' ||
    event.contentType !== 'text' ||
    !privateTelegramMessage
  ) {
    return null;
  }

  const queued = await enqueueDelayedAiReply({
    accountId: connection.account_id,
    conversationId: persisted.conversationId,
    contactId: persisted.contactId,
    configOwnerUserId: connection.user_id,
    inboundMessageId: persisted.messageId,
    inboundCreatedAt: persisted.createdAt,
  });
  return queued ? persisted.createdAt : null;
}
