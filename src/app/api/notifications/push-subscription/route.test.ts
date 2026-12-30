import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({
    accountId: 'account-1',
    userId: 'user-1',
  })),
  toErrorResponse: vi.fn(() =>
    Response.json({ error: 'Unexpected error' }, { status: 500 })
  ),
}));

import { POST } from './route';

describe('push subscription endpoint validation', () => {
  beforeEach(() => {
    vi.stubEnv('VAPID_PUBLIC_KEY', 'public-key');
    vi.stubEnv('VAPID_PRIVATE_KEY', 'private-key');
    vi.stubEnv('VAPID_SUBJECT', 'mailto:admin@example.com');
  });

  it('rejects non-push-service hosts instead of making arbitrary server requests', async () => {
    const request = new Request(
      'https://crm.example.com/api/notifications/push-subscription',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: 'https://attacker.example/push',
          keys: {
            p256dh: 'A'.repeat(65),
            auth: 'B'.repeat(22),
          },
        }),
      }
    );

    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: 'A valid browser push subscription is required',
    });
  });
});
