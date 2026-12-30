import { createHmac, timingSafeEqual } from 'node:crypto';

export const META_OAUTH_COOKIE_NAME = 'meta-channel-oauth-state';
export const META_OAUTH_COOKIE_PATH = '/api/channels/meta/callback';

export interface MetaOAuthState {
  state: string;
  accountId: string;
  userId: string;
  expiresAt: number;
}

export function signMetaOAuthState(
  state: MetaOAuthState,
  appSecret: string
): string {
  const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
  const signature = createHmac('sha256', appSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

export function verifyMetaOAuthState(
  value: string | undefined,
  appSecret: string,
  now = Date.now()
): MetaOAuthState | null {
  if (!value) return null;
  const separator = value.lastIndexOf('.');
  if (separator <= 0) return null;

  const payload = value.slice(0, separator);
  const providedSignature = Buffer.from(
    value.slice(separator + 1),
    'base64url'
  );
  const expectedSignature = createHmac('sha256', appSecret)
    .update(payload)
    .digest();
  if (
    providedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(providedSignature, expectedSignature)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as Partial<MetaOAuthState>;
    if (
      typeof parsed.state !== 'string' ||
      parsed.state.length !== 43 ||
      typeof parsed.accountId !== 'string' ||
      !parsed.accountId ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.expiresAt !== 'number' ||
      !Number.isSafeInteger(parsed.expiresAt) ||
      parsed.expiresAt <= now
    ) {
      return null;
    }
    return parsed as MetaOAuthState;
  } catch {
    return null;
  }
}

export function createMetaAuthorizationUrl(params: {
  appId: string;
  configId: string;
  redirectUri: string;
  state: string;
  graphVersion: string;
}): URL {
  const url = new URL(
    `https://www.facebook.com/${params.graphVersion}/dialog/oauth`
  );
  url.searchParams.set('client_id', params.appId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('override_default_response_type', 'true');
  url.searchParams.set('state', params.state);
  url.searchParams.set('config_id', params.configId);
  return url;
}
