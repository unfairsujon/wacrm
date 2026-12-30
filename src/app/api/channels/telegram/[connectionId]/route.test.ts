import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  afterCallbacks: [] as (() => Promise<void> | void)[],
  parseTelegramMessage: vi.fn(),
  persistChannelInboundEvent: vi.fn(),
  dispatchPersistedChannelInbound: vi.fn(),
  processDueAiRepliesAfterGrace: vi.fn(),
  connection: {
    id: '123e4567-e89b-12d3-a456-426614174000',
    account_id: 'account-1',
    user_id: 'owner-1',
    platform: 'telegram',
    external_account_id: 'bot-1',
    display_name: 'Support bot',
    access_token_encrypted: 'encrypted-token',
    webhook_secret_encrypted: 'encrypted-secret',
    status: 'connected',
    metadata: {},
  },
  event: {
    platform: 'telegram',
    externalPeerId: 'chat-1',
    externalMessageId: 'message-1',
    text: 'Can you help?',
    contentType: 'text',
    occurredAt: '2026-12-27T00:00:00.000Z',
    displayName: 'Customer',
    threadType: 'message',
    context: { chatType: 'private' },
  },
  persisted: {
    conversationId: 'conversation-1',
    contactId: 'contact-1',
    messageId: 'stored-message-1',
    createdAt: '2026-12-27T00:00:00.000Z',
    isNew: true,
  },
}));

vi.mock('next/server', () => ({
  after: (callback: () => Promise<void> | void) => {
    h.afterCallbacks.push(callback);
  },
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, init }),
  },
}));

vi.mock('@/lib/channels/server', () => ({
  decryptChannelSecret: () => 'webhook-secret',
  getChannelAdminClient: () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: () =>
          Promise.resolve({ data: h.connection, error: null }),
      };
      return chain;
    },
  }),
  persistChannelInboundEvent: h.persistChannelInboundEvent,
}));

vi.mock('@/lib/channels/events', () => ({
  parseTelegramMessage: h.parseTelegramMessage,
}));

vi.mock('@/lib/channels/dispatch', () => ({
  dispatchPersistedChannelInbound: h.dispatchPersistedChannelInbound,
}));

vi.mock('@/lib/ai/reply-queue', () => ({
  processDueAiRepliesAfterGrace: h.processDueAiRepliesAfterGrace,
}));

import { POST } from './route';

const CONNECTION_ID = '123e4567-e89b-12d3-a456-426614174000';

function request() {
  return new Request('https://example.test/api/channels/telegram/webhook', {
    method: 'POST',
    headers: {
      'x-telegram-bot-api-secret-token': 'webhook-secret',
    },
    body: JSON.stringify({ update_id: 1 }),
  });
}

async function invokeWebhook() {
  const response = await POST(request(), {
    params: Promise.resolve({ connectionId: CONNECTION_ID }),
  });
  for (const callback of h.afterCallbacks) await callback();
  return response;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.afterCallbacks = [];
  h.parseTelegramMessage.mockReturnValue(h.event);
  h.persistChannelInboundEvent.mockResolvedValue(h.persisted);
  h.dispatchPersistedChannelInbound.mockResolvedValue(
    '2026-12-27T00:00:00.000Z'
  );
  h.processDueAiRepliesAfterGrace.mockResolvedValue({ processed: 1 });
});

describe('Telegram inbound webhook', () => {
  it('hands persisted messages to the shared channel dispatcher', async () => {
    const response = await invokeWebhook();

    expect(response).toMatchObject({ body: { status: 'received' } });
    expect(h.dispatchPersistedChannelInbound).toHaveBeenCalledWith({
      connection: h.connection,
      event: h.event,
      persisted: h.persisted,
    });
    expect(h.processDueAiRepliesAfterGrace).toHaveBeenCalledWith(
      '2026-12-27T00:00:00.000Z'
    );
  });

  it('does not drain an AI queue when the dispatcher declines the message', async () => {
    h.parseTelegramMessage.mockReturnValue({
      ...h.event,
      context: { chatType: 'group' },
    });
    h.dispatchPersistedChannelInbound.mockResolvedValue(null);

    await invokeWebhook();

    expect(h.dispatchPersistedChannelInbound).toHaveBeenCalled();
    expect(h.processDueAiRepliesAfterGrace).not.toHaveBeenCalled();
  });
});
