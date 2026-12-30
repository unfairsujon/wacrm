import { describe, expect, it } from 'vitest';
import { buildInboundMessagePush } from './push';

describe('buildInboundMessagePush', () => {
  it('opens the exact inbox conversation without exposing message contents', () => {
    const message = buildInboundMessagePush({
      conversationId: 'conversation-42',
    });
    expect(typeof message.data).toBe('string');
    if (typeof message.data !== 'string') {
      throw new Error('Push notification data must be serialized JSON.');
    }
    const notification = JSON.parse(message.data);

    expect(notification.url).toBe('/inbox?c=conversation-42');
    expect(notification.title).toBe('New customer message');
    expect(notification.body).toBe('Open your inbox to reply.');
  });
});
