import { describe, expect, it } from 'vitest';
import {
  createMetaAuthorizationUrl,
  signMetaOAuthState,
  verifyMetaOAuthState,
} from './meta-oauth';

describe('Meta OAuth helpers', () => {
  it('signs a state cookie and rejects tampering or expiry', () => {
    const now = 1_800_000_000_000;
    const state = {
      state: 'a'.repeat(43),
      accountId: 'account-1',
      userId: 'user-1',
      expiresAt: now + 60_000,
    };
    const cookie = signMetaOAuthState(state, 'app-secret');

    expect(verifyMetaOAuthState(cookie, 'app-secret', now)).toEqual(state);
    expect(verifyMetaOAuthState(`${cookie}x`, 'app-secret', now)).toBeNull();
    expect(
      verifyMetaOAuthState(
        signMetaOAuthState({ ...state, expiresAt: now }, 'app-secret'),
        'app-secret',
        now
      )
    ).toBeNull();
  });

  it('requests a server authorization code and the channel permissions', () => {
    const url = createMetaAuthorizationUrl({
      appId: 'app-123',
      configId: 'config-123',
      redirectUri: 'https://crm.example/api/channels/meta/callback',
      state: 'state-value',
      graphVersion: 'v23.0',
    });

    expect(url.origin).toBe('https://www.facebook.com');
    expect(url.pathname).toBe('/v23.0/dialog/oauth');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://crm.example/api/channels/meta/callback'
    );
    expect(url.searchParams.get('config_id')).toBe('config-123');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('override_default_response_type')).toBe('true');
    expect(url.searchParams.has('scope')).toBe(false);
  });
});
