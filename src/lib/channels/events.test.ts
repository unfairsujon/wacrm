import { describe, expect, it } from 'vitest';
import { parseMetaChannelEvents, parseTelegramMessage } from './events';

describe('parseTelegramMessage', () => {
  it('keeps numeric IDs intact and maps a private message to an inbox event', () => {
    const event = parseTelegramMessage({
      update_id: 90,
      message: {
        message_id: 31,
        date: 1_700_000_000,
        text: 'Hello',
        chat: { id: 123456789, type: 'private' },
        from: { id: 123456789, first_name: 'Rina', username: 'rina' },
      },
    });

    expect(event).toMatchObject({
      platform: 'telegram',
      externalPeerId: '123456789',
      externalMessageId: '31',
      text: 'Hello',
      displayName: 'Rina',
      username: 'rina',
      threadType: 'message',
    });
  });

  it('ignores bot-authored messages and non-message updates', () => {
    expect(parseTelegramMessage({ update_id: 1 })).toBeNull();
    expect(
      parseTelegramMessage({
        message: {
          message_id: 1,
          date: 1_700_000_000,
          text: 'bot',
          chat: { id: 12 },
          from: { id: 12, is_bot: true },
        },
      })
    ).toBeNull();
  });
});

describe('parseMetaChannelEvents', () => {
  it('parses Messenger text messages and Facebook comment threads', () => {
    const events = parseMetaChannelEvents({
      object: 'page',
      entry: [
        {
          id: 'page-10',
          messaging: [
            {
              sender: { id: 'customer-1' },
              timestamp: 1_700_000_000_000,
              message: { mid: 'mid-1', text: 'Hi there' },
            },
            {
              sender: { id: 'page-10' },
              timestamp: 1_700_000_000_000,
              message: { mid: 'echo-1', text: 'Echo', is_echo: true },
            },
          ],
          changes: [
            {
              field: 'feed',
              value: {
                item: 'comment',
                verb: 'add',
                comment_id: 'comment-1',
                parent_id: 'parent-comment-1',
                post_id: 'post-9',
                from: { id: 'customer-2', name: 'Sam' },
                message: 'Is this available?',
              },
            },
            {
              field: 'feed',
              value: { item: 'status', verb: 'add' },
            },
          ],
        },
      ],
    });

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      platform: 'facebook',
      externalAccountId: 'page-10',
      externalPeerId: 'customer-1',
      externalMessageId: 'mid-1',
      text: 'Hi there',
      threadType: 'message',
    });
    expect(events[1]).toMatchObject({
      platform: 'facebook',
      externalAccountId: 'page-10',
      externalPeerId: 'customer-2',
      externalMessageId: 'comment-1',
      externalThreadId: 'comment-1',
      text: 'Is this available?',
      threadType: 'comment',
      context: {
        postId: 'post-9',
        commentId: 'comment-1',
        parentId: 'parent-comment-1',
      },
    });
  });

  it('parses Instagram comments and rejects unrelated objects', () => {
    const events = parseMetaChannelEvents({
      object: 'instagram',
      entry: [
        {
          id: 'ig-42',
          changes: [
            {
              field: 'comments',
              value: {
                id: 'ig-comment-3',
                media: { id: 'ig-media-2' },
                from: { id: 'ig-user-3', username: 'customer' },
                text: 'Love this!',
                timestamp: 1_700_000_000,
              },
            },
          ],
        },
      ],
    });

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      platform: 'instagram',
      externalAccountId: 'ig-42',
      externalPeerId: 'ig-user-3',
      externalThreadId: 'ig-comment-3',
      threadType: 'comment',
      context: { mediaId: 'ig-media-2' },
    });
    expect(parseMetaChannelEvents({ object: 'other', entry: [] })).toEqual([]);
  });
});
