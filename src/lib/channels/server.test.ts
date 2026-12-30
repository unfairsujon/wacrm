import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  conversation: {
    id: 'conversation-1',
    channel: 'telegram',
    channel_connection_id: 'connection-1',
    external_peer_id: 'chat-1',
    external_thread_id: null,
    thread_type: 'message',
  },
  connection: {
    id: 'connection-1',
    account_id: 'account-1',
    user_id: 'owner-1',
    platform: 'telegram',
    external_account_id: 'bot-1',
    display_name: 'Support bot',
    access_token_encrypted: 'encrypted-token',
    webhook_secret_encrypted: null,
    status: 'connected',
    metadata: {},
  },
  insertedMessage: null as Record<string, unknown> | null,
  conversationUpdate: null as Record<string, unknown> | null,
}));

const db = {
  from(table: string) {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: () =>
        Promise.resolve({
          data: table === 'conversations' ? h.conversation : h.connection,
          error: null,
        }),
      insert: (row: Record<string, unknown>) => {
        h.insertedMessage = row;
        return Promise.resolve({ error: null });
      },
      update: (row: Record<string, unknown>) => {
        h.conversationUpdate = row;
        return chain;
      },
      then: (resolve: (value: { error: null }) => unknown) =>
        Promise.resolve({ error: null }).then(resolve),
    };
    return chain;
  },
};

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => db,
}));

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: () => 'bot-token',
  encrypt: (value: string) => value,
}));

vi.mock('@/lib/billing/account-access', () => ({
  checkAccountMessagingAccess: vi.fn().mockResolvedValue({
    allowed: true,
    message: 'Messaging allowed',
    statusCode: 402,
  }),
}));

import { sendChannelAiReply, sendChannelBotText } from './server';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.ENCRYPTION_KEY;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  h.insertedMessage = null;
  h.conversationUpdate = null;
});

describe('sendChannelAiReply', () => {
  it('sends, persists, and marks a Telegram response as AI-generated', async () => {
    process.env.ENCRYPTION_KEY = 'test-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, result: { message_id: 321 } }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await sendChannelAiReply({
      accountId: 'account-1',
      conversationId: 'conversation-1',
      text: 'Hello from the assistant',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.telegram.org/botbot-token/sendMessage',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          chat_id: 'chat-1',
          text: 'Hello from the assistant',
        }),
      })
    );
    expect(h.insertedMessage).toMatchObject({
      conversation_id: 'conversation-1',
      sender_type: 'bot',
      content_text: 'Hello from the assistant',
      external_message_id: '321',
      status: 'sent',
      ai_generated: true,
    });
    expect(h.conversationUpdate).toMatchObject({
      last_message_text: 'Hello from the assistant',
    });
  });

  it('persists automation and flow text without the AI badge', async () => {
    process.env.ENCRYPTION_KEY = 'test-key';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: true, result: { message_id: 654 } }),
          { status: 200 }
        )
      )
    );

    await sendChannelBotText({
      accountId: 'account-1',
      conversationId: 'conversation-1',
      text: 'Automation response',
    });

    expect(h.insertedMessage).toMatchObject({
      sender_type: 'bot',
      content_text: 'Automation response',
      external_message_id: '654',
      ai_generated: false,
    });
  });
});
