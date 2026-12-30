import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  runAutomationsForTrigger: vi.fn(),
  dispatchInboundToFlows: vi.fn(),
  enqueueDelayedAiReply: vi.fn(),
  sendInboundMessagePushes: vi.fn(),
  connection: {
    id: 'connection-1',
    account_id: 'account-1',
    user_id: 'owner-1',
    platform: 'facebook' as const,
    external_account_id: 'page-1',
    display_name: 'Support page',
    access_token_encrypted: 'encrypted-token',
    webhook_secret_encrypted: null,
    status: 'connected' as const,
    metadata: {},
  },
  event: {
    platform: 'facebook' as const,
    externalPeerId: 'customer-1',
    externalMessageId: 'message-1',
    text: 'Hello',
    contentType: 'text' as const,
    occurredAt: '2026-12-27T00:00:00.000Z',
    displayName: 'Customer',
    threadType: 'message' as const,
    context: {},
  },
  persisted: {
    conversationId: 'conversation-1',
    contactId: 'contact-1',
    messageId: 'stored-message-1',
    createdAt: '2026-12-27T00:00:00.000Z',
    isNew: true,
    isFirstInboundMessage: true,
  },
}));

vi.mock('@/lib/automations/engine', () => ({
  runAutomationsForTrigger: h.runAutomationsForTrigger,
}));

vi.mock('@/lib/flows/engine', () => ({
  dispatchInboundToFlows: h.dispatchInboundToFlows,
}));

vi.mock('@/lib/ai/reply-queue', () => ({
  enqueueDelayedAiReply: h.enqueueDelayedAiReply,
}));

vi.mock('@/lib/notifications/push', () => ({
  sendInboundMessagePushes: h.sendInboundMessagePushes,
}));

vi.mock('./server', () => ({
  getChannelAdminClient: () => ({}),
}));

import { dispatchPersistedChannelInbound } from './dispatch';

beforeEach(() => {
  vi.clearAllMocks();
  h.dispatchInboundToFlows.mockResolvedValue({ consumed: false });
  h.runAutomationsForTrigger.mockResolvedValue(undefined);
  h.enqueueDelayedAiReply.mockResolvedValue(true);
  h.sendInboundMessagePushes.mockResolvedValue(undefined);
});

describe('dispatchPersistedChannelInbound', () => {
  it('runs flows, automations, AI queueing, and notifications for a new DM', async () => {
    await expect(
      dispatchPersistedChannelInbound({
        connection: h.connection,
        event: h.event,
        persisted: h.persisted,
      })
    ).resolves.toBe(h.persisted.createdAt);

    expect(h.dispatchInboundToFlows).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'account-1',
        userId: 'owner-1',
        contactId: 'contact-1',
        conversationId: 'conversation-1',
        isFirstInboundMessage: true,
        message: {
          kind: 'text',
          text: 'Hello',
          meta_message_id: 'message-1',
        },
      })
    );
    expect(h.runAutomationsForTrigger.mock.calls.map(([args]) => args.triggerType))
      .toEqual([
        'first_inbound_message',
        'new_message_received',
        'keyword_match',
      ]);
    expect(h.enqueueDelayedAiReply).toHaveBeenCalledWith({
      accountId: 'account-1',
      conversationId: 'conversation-1',
      contactId: 'contact-1',
      configOwnerUserId: 'owner-1',
      inboundMessageId: 'stored-message-1',
      inboundCreatedAt: '2026-12-27T00:00:00.000Z',
    });
    expect(h.sendInboundMessagePushes).toHaveBeenCalledWith(
      expect.anything(),
      'account-1',
      { conversationId: 'conversation-1' }
    );
  });

  it('lets a matching flow own the message instead of also firing automations or AI', async () => {
    h.dispatchInboundToFlows.mockResolvedValue({
      consumed: true,
      outcome: 'started',
    });

    const queuedAt = await dispatchPersistedChannelInbound({
      connection: h.connection,
      event: h.event,
      persisted: h.persisted,
    });

    expect(queuedAt).toBeNull();
    expect(
      h.runAutomationsForTrigger.mock.calls.map(([args]) => args.triggerType)
    ).toEqual(['first_inbound_message']);
    expect(h.enqueueDelayedAiReply).not.toHaveBeenCalled();
  });

  it('runs configured comment automations without exposing comments to AI or flows', async () => {
    const comment = {
      ...h.event,
      threadType: 'comment' as const,
      externalThreadId: 'comment-1',
    };

    const queuedAt = await dispatchPersistedChannelInbound({
      connection: h.connection,
      event: comment,
      persisted: h.persisted,
    });

    expect(queuedAt).toBeNull();
    expect(h.dispatchInboundToFlows).not.toHaveBeenCalled();
    expect(h.runAutomationsForTrigger).toHaveBeenCalledTimes(3);
    expect(h.runAutomationsForTrigger).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({
          channel_platform: 'facebook',
          thread_type: 'comment',
        }),
      })
    );
    expect(h.enqueueDelayedAiReply).not.toHaveBeenCalled();
  });

  it('does not queue AI replies for Telegram group messages', async () => {
    const telegramConnection = {
      ...h.connection,
      platform: 'telegram' as const,
    };
    const groupEvent = {
      ...h.event,
      platform: 'telegram' as const,
      context: { chatType: 'group' },
    };

    await dispatchPersistedChannelInbound({
      connection: telegramConnection,
      event: groupEvent,
      persisted: h.persisted,
    });

    expect(h.enqueueDelayedAiReply).not.toHaveBeenCalled();
  });

  it('ignores duplicate provider deliveries', async () => {
    await dispatchPersistedChannelInbound({
      connection: h.connection,
      event: h.event,
      persisted: { ...h.persisted, isNew: false },
    });

    expect(h.sendInboundMessagePushes).not.toHaveBeenCalled();
    expect(h.dispatchInboundToFlows).not.toHaveBeenCalled();
    expect(h.runAutomationsForTrigger).not.toHaveBeenCalled();
    expect(h.enqueueDelayedAiReply).not.toHaveBeenCalled();
  });
});
