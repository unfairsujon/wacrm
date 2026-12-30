import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AiConfig } from './types';
import {
  buildBusinessBehavior,
  EMPTY_BUSINESS_PROFILE,
} from './business-profile';

// Shared, hoisted mock state so the module mocks can close over it.
const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  buildConversationContext: vi.fn(),
  retrieveKnowledge: vi.fn(),
  generateReply: vi.fn(),
  engineSendText: vi.fn(),
  sendChannelAiReply: vi.fn(),
  state: {
    conv: null as Record<string, unknown> | null,
    autoResponders: [] as { id: string }[],
    updatePayload: null as Record<string, unknown> | null,
    inboundMessage: {
      id: 'inbound-1',
      created_at: new Date().toISOString(),
      sender_type: 'customer',
    } as Record<string, unknown> | null,
    latestInboundId: 'inbound-1' as string | null,
    replyAfterInbound: null as { id: string } | null,
  },
}));

vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }));
vi.mock('./context', () => ({
  buildConversationContext: h.buildConversationContext,
}));
vi.mock('./knowledge', () => ({ retrieveKnowledge: h.retrieveKnowledge }));
vi.mock('./generate', () => ({ generateReply: h.generateReply }));
vi.mock('@/lib/flows/meta-send', () => ({ engineSendText: h.engineSendText }));
vi.mock('@/lib/channels/server', () => ({
  sendChannelAiReply: h.sendChannelAiReply,
}));
vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      if (table === 'automations') {
        // .select().eq().eq().in().limit() → active auto-responders
        const chain = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          limit: () =>
            Promise.resolve({ data: h.state.autoResponders, error: null }),
        };
        return chain;
      }
      if (table === 'messages') {
        const filters: Record<string, unknown> = {};
        let senderTypes: unknown[] | null = null;
        const chain = {
          select: () => chain,
          eq: (column: string, value: unknown) => {
            filters[column] = value;
            return chain;
          },
          in: (_column: string, values: unknown[]) => {
            senderTypes = values;
            return chain;
          },
          gt: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => {
            if (filters.id) {
              return Promise.resolve({
                data: h.state.inboundMessage,
                error: null,
              });
            }
            if (senderTypes) {
              return Promise.resolve({
                data: h.state.replyAfterInbound,
                error: null,
              });
            }
            if (filters.sender_type === 'customer') {
              return Promise.resolve({
                data: h.state.latestInboundId
                  ? { id: h.state.latestInboundId }
                  : null,
                error: null,
              });
            }
            return Promise.resolve({ data: null, error: null });
          },
        };
        return chain;
      }
      // conversations
      return {
        select: () => {
          const chain = {
            eq: () => chain,
            maybeSingle: () =>
              Promise.resolve({ data: h.state.conv, error: null }),
          };
          return chain;
        },
        update: (payload: Record<string, unknown>) => {
          h.state.updatePayload = payload;
          const chain = {
            eq: () => chain,
            is: () => chain,
            select: () => chain,
            maybeSingle: () =>
              Promise.resolve({ data: { id: 'conv-1' }, error: null }),
            then: (resolve: (value: { error: null }) => unknown) =>
              Promise.resolve({ error: null }).then(resolve),
          };
          return chain;
        },
      };
    },
  }),
}));

import { dispatchInboundToAiReply } from './auto-reply';

const ARGS = {
  accountId: 'acct-1',
  conversationId: 'conv-1',
  contactId: 'contact-1',
  configOwnerUserId: 'user-1',
};

function aiConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    provider: 'openai',
    model: 'gpt-test',
    apiKey: 'sk-test',
    systemPrompt: null,
    isActive: true,
    autoReplyEnabled: true,
    handoffAgentId: null,
    embeddingsApiKey: null,
    ...overrides,
  };
}

beforeEach(() => {
  h.state.conv = {
    assigned_agent_id: null,
    ai_autoreply_disabled: false,
    ai_reply_count: 0,
    channel: 'whatsapp',
    thread_type: 'message',
  };
  h.state.autoResponders = [];
  h.state.updatePayload = null;
  h.state.inboundMessage = {
    id: 'inbound-1',
    created_at: new Date().toISOString(),
    sender_type: 'customer',
  };
  h.state.latestInboundId = 'inbound-1';
  h.state.replyAfterInbound = null;
  h.loadAiConfig.mockResolvedValue(aiConfig());
  h.buildConversationContext.mockResolvedValue([
    { role: 'user', content: 'hi' },
  ]);
  h.retrieveKnowledge.mockResolvedValue([]);
  h.generateReply.mockResolvedValue({ text: 'Hello!', handoff: false });
  h.engineSendText.mockResolvedValue({ whatsapp_message_id: 'm1' });
  h.sendChannelAiReply.mockResolvedValue(undefined);
});

describe('dispatchInboundToAiReply — eligibility gates', () => {
  it('sends on the happy path without a reply-count slot claim', async () => {
    await dispatchInboundToAiReply(ARGS);
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' })
    );
    expect(h.generateReply).toHaveBeenCalledWith(
      expect.objectContaining({ maxOutputTokens: 256 })
    );
  });

  it('grounds the reply in retrieved knowledge', async () => {
    h.retrieveKnowledge.mockResolvedValue(['Returns accepted within 30 days.']);
    await dispatchInboundToAiReply(ARGS);
    expect(h.retrieveKnowledge).toHaveBeenCalled();
    const systemPrompt = h.generateReply.mock.calls[0][0]
      .systemPrompt as string;
    expect(systemPrompt).toContain('Returns accepted within 30 days.');
  });

  it('sends Messenger replies through the connected channel', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      channel: 'facebook',
      thread_type: 'message',
    };

    const outcome = await dispatchInboundToAiReply(ARGS);

    expect(outcome).toBe('sent');
    expect(h.engineSendText).not.toHaveBeenCalled();
    expect(h.sendChannelAiReply).toHaveBeenCalledWith({
      accountId: 'acct-1',
      conversationId: 'conv-1',
      text: 'Hello!',
    });
  });

  it('stands down when a social channel automation may reply', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      channel: 'instagram',
      thread_type: 'message',
    };
    h.state.autoResponders = [{ id: 'auto-1' }];

    const outcome = await dispatchInboundToAiReply(ARGS);

    expect(outcome).toBe('skipped');
    expect(h.sendChannelAiReply).not.toHaveBeenCalled();
  });

  it('stands down when an active message-level automation exists', async () => {
    h.state.autoResponders = [{ id: 'auto-1' }];
    await dispatchInboundToAiReply(ARGS);
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('skips when AI is off / not configured', async () => {
    h.loadAiConfig.mockResolvedValue(null);
    await dispatchInboundToAiReply(ARGS);
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('skips when auto-reply is disabled for the account', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ autoReplyEnabled: false }));
    await dispatchInboundToAiReply(ARGS);
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('skips when a human agent is assigned', async () => {
    h.state.conv = {
      assigned_agent_id: 'agent-9',
      ai_autoreply_disabled: false,
      ai_reply_count: 0,
    };
    await dispatchInboundToAiReply(ARGS);
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('skips when auto-reply was disabled on this conversation', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: true,
      ai_reply_count: 0,
    };
    await dispatchInboundToAiReply(ARGS);
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('keeps the per-conversation AI-off switch authoritative in the queue', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: true,
      channel: 'facebook',
      thread_type: 'message',
    };

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('skipped');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.sendChannelAiReply).not.toHaveBeenCalled();
  });

  it('still replies when the historical counter exceeds the former cap', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      ai_reply_count: 10,
    };
    await dispatchInboundToAiReply(ARGS);
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' })
    );
  });

  it('takes over an unanswered thread after its wait period', async () => {
    h.state.conv = {
      assigned_agent_id: 'agent-9',
      ai_autoreply_disabled: false,
    };

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('sent');
    expect(h.state.updatePayload).toMatchObject({
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
    });
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-1', text: 'Hello!' })
    );
  });

  it('does not take over when a human replied during the wait', async () => {
    h.state.conv = {
      assigned_agent_id: 'agent-9',
      ai_autoreply_disabled: true,
    };
    h.state.replyAfterInbound = { id: 'agent-reply' };

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('skipped');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
    expect(h.state.updatePayload).toBeNull();
  });

  it('does not send for an inbound superseded by a newer customer message', async () => {
    h.state.latestInboundId = 'newer-inbound';

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('skipped');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('does not send freeform replies outside WhatsApp’s 24-hour window', async () => {
    h.state.inboundMessage = {
      id: 'inbound-1',
      created_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      sender_type: 'customer',
    };

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('skipped');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
  });

  it('keeps Telegram AI replies available after 24 hours', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      channel: 'telegram',
      thread_type: 'message',
    };
    h.state.inboundMessage = {
      id: 'inbound-1',
      created_at: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      sender_type: 'customer',
    };

    const outcome = await dispatchInboundToAiReply({
      ...ARGS,
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });

    expect(outcome).toBe('sent');
    expect(h.sendChannelAiReply).toHaveBeenCalled();
  });

  it('does not publish an AI response to a public comment thread', async () => {
    h.state.conv = {
      assigned_agent_id: null,
      ai_autoreply_disabled: false,
      channel: 'facebook',
      thread_type: 'comment',
    };

    const outcome = await dispatchInboundToAiReply(ARGS);

    expect(outcome).toBe('skipped');
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.sendChannelAiReply).not.toHaveBeenCalled();
  });

  it('skips when there is nothing to reply to', async () => {
    h.buildConversationContext.mockResolvedValue([]);
    await dispatchInboundToAiReply(ARGS);
    expect(h.generateReply).not.toHaveBeenCalled();
    expect(h.engineSendText).not.toHaveBeenCalled();
  });
});

describe('dispatchInboundToAiReply — handoff', () => {
  it('sends an acknowledgement before handing an unknown request to a human', async () => {
    h.generateReply.mockResolvedValue({ text: '', handoff: true });
    const outcome = await dispatchInboundToAiReply(ARGS);
    expect(outcome).toBe('handed_off');
    const systemPrompt = h.generateReply.mock.calls[0][0]
      .systemPrompt as string;
    expect(systemPrompt).toContain('brief, truthful acknowledgement');
    expect(systemPrompt).toContain('Never return only the handoff marker');
    expect(h.state.updatePayload).toMatchObject({
      ai_autoreply_disabled: true,
    });
    expect(h.state.updatePayload?.ai_handoff_summary).toContain(
      'AI agent handed off'
    );
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Thanks for your message. I’m passing this to our team so they can help with accurate information.',
        aiGenerated: true,
      })
    );
    // No handoff target configured → conversation left unassigned.
    expect(h.state.updatePayload).not.toHaveProperty('assigned_agent_id');
  });

  it('sends the model acknowledgement when handing off', async () => {
    h.generateReply.mockResolvedValue({
      text: 'I am passing this to our team for accurate information.',
      handoff: true,
    });

    await dispatchInboundToAiReply(ARGS);

    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'I am passing this to our team for accurate information.',
        aiGenerated: true,
      })
    );
  });

  it('sends the safe fallback and hands off when generation fails', async () => {
    h.generateReply.mockRejectedValue(new Error('provider unavailable'));
    const outcome = await dispatchInboundToAiReply(ARGS);
    expect(outcome).toBe('handed_off');
    expect(h.state.updatePayload).toMatchObject({
      ai_autoreply_disabled: true,
    });
    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'Thanks for your message. I’m passing this to our team so they can help with accurate information.',
        aiGenerated: true,
      })
    );
  });

  it('uses the account preferred Bengali language for fallback handoffs', async () => {
    h.loadAiConfig.mockResolvedValue(
      aiConfig({
        systemPrompt: buildBusinessBehavior({
          ...EMPTY_BUSINESS_PROFILE,
          languages: 'বাংলা',
        }),
      })
    );
    h.generateReply.mockRejectedValue(new Error('provider unavailable'));

    await dispatchInboundToAiReply(ARGS);

    expect(h.engineSendText).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'ধন্যবাদ—সঠিক তথ্য দিতে বিষয়টি আমাদের টিমের কাছে পাঠাচ্ছি।',
        aiGenerated: true,
      })
    );
  });

  it('routes to the configured handoff agent on handoff', async () => {
    h.loadAiConfig.mockResolvedValue(aiConfig({ handoffAgentId: 'agent-7' }));
    h.generateReply.mockResolvedValue({ text: '', handoff: true });
    await dispatchInboundToAiReply(ARGS);
    expect(h.state.updatePayload).toMatchObject({
      ai_autoreply_disabled: true,
      assigned_agent_id: 'agent-7',
    });
  });
});
