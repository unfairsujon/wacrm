import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  dispatchInboundToAiReply: vi.fn(),
  inserted: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  dueJobs: [] as Record<string, unknown>[],
}));

vi.mock('./admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: () => Promise.resolve({ data: h.dueJobs, error: null }),
        maybeSingle: () =>
          Promise.resolve({ data: { id: 'job-1' }, error: null }),
        upsert: (row: Record<string, unknown>) => {
          h.inserted = row;
          return Promise.resolve({ error: null });
        },
        update: (row: Record<string, unknown>) => {
          h.updates.push(row);
          return chain;
        },
        then: (resolve: (value: { error: null }) => unknown) =>
          Promise.resolve({ error: null }).then(resolve),
      };
      return chain;
    },
  }),
}));
vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }));
vi.mock('./auto-reply', () => ({
  dispatchInboundToAiReply: h.dispatchInboundToAiReply,
}));

import {
  AI_REPLY_WAIT_MS,
  enqueueDelayedAiReply,
  processDueAiReplies,
  processDueAiRepliesAfterGrace,
} from './reply-queue';

const args = {
  accountId: 'account-1',
  conversationId: 'conversation-1',
  contactId: 'contact-1',
  configOwnerUserId: 'owner-1',
  inboundMessageId: 'inbound-1',
  inboundCreatedAt: '2026-01-01T00:00:00.000Z',
};

beforeEach(() => {
  h.inserted = null;
  h.updates = [];
  h.dueJobs = [];
  h.loadAiConfig.mockResolvedValue({ autoReplyEnabled: true });
  h.dispatchInboundToAiReply.mockResolvedValue('sent');
});

describe('enqueueDelayedAiReply', () => {
  it('schedules an eligible inbound after a short human-response grace period', async () => {
    await expect(enqueueDelayedAiReply(args)).resolves.toBe(true);
    expect(h.inserted).toMatchObject({
      inbound_message_id: 'inbound-1',
      run_at: '2026-01-01T00:00:05.000Z',
    });
  });

  it('does not queue messages when account auto-reply is disabled', async () => {
    h.loadAiConfig.mockResolvedValue({ autoReplyEnabled: false });
    await expect(enqueueDelayedAiReply(args)).resolves.toBe(false);
    expect(h.inserted).toBeNull();
  });
});

describe('processDueAiReplies', () => {
  it('claims due work once and passes takeover context to the AI dispatcher', async () => {
    h.dueJobs = [
      {
        id: 'job-1',
        account_id: 'account-1',
        conversation_id: 'conversation-1',
        contact_id: 'contact-1',
        config_owner_user_id: 'owner-1',
        inbound_message_id: 'inbound-1',
      },
    ];

    await expect(processDueAiReplies()).resolves.toEqual({ processed: 1 });

    expect(h.dispatchInboundToAiReply).toHaveBeenCalledWith({
      accountId: 'account-1',
      conversationId: 'conversation-1',
      contactId: 'contact-1',
      configOwnerUserId: 'owner-1',
      inboundMessageId: 'inbound-1',
      allowHumanTakeover: true,
    });
    expect(h.updates).toEqual([
      { status: 'processing' },
      {
        status: 'sent',
        error_message: null,
        processed_at: expect.any(String),
      },
    ]);
  });
});

describe('processDueAiRepliesAfterGrace', () => {
  it('drains newly queued work after the short grace period', async () => {
    vi.useFakeTimers();
    h.dueJobs = [
      {
        id: 'job-1',
        account_id: 'account-1',
        conversation_id: 'conversation-1',
        contact_id: 'contact-1',
        config_owner_user_id: 'owner-1',
        inbound_message_id: 'inbound-1',
      },
    ];

    try {
      const pending = processDueAiRepliesAfterGrace(
        new Date().toISOString()
      );
      await vi.advanceTimersByTimeAsync(AI_REPLY_WAIT_MS);
      await expect(pending).resolves.toEqual({ processed: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});
