import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  ChannelSetupError,
  connectMetaAccount,
  metaRequest,
  type JsonObject,
} from '@/lib/channels/meta-connection';
import {
  META_OAUTH_COOKIE_NAME,
  META_OAUTH_COOKIE_PATH,
  verifyMetaOAuthState,
} from '@/lib/channels/meta-oauth';

const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v23.0';

function publicBaseUrl(request: Request): URL {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const base = new URL(configured || request.url);
  const isLocalHttp =
    base.protocol === 'http:' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    base.username ||
    base.password ||
    (base.protocol !== 'https:' && !isLocalHttp)
  ) {
    throw new Error('NEXT_PUBLIC_SITE_URL must use HTTPS');
  }
  return new URL(base.origin);
}

function redirectToSettings(
  baseUrl: URL,
  secure: boolean,
  outcome: 'success' | 'cancelled' | 'failed',
  values: Record<string, string> = {}
): NextResponse {
  const destination = new URL('/settings', baseUrl);
  destination.searchParams.set('tab', 'channels');
  destination.searchParams.set('meta_connect', outcome);
  for (const [key, value] of Object.entries(values)) {
    destination.searchParams.set(key, value);
  }

  const response = NextResponse.redirect(destination);
  response.cookies.set(META_OAUTH_COOKIE_NAME, '', {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: META_OAUTH_COOKIE_PATH,
    maxAge: 0,
    expires: new Date(0),
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

async function exchangeCodeForLongLivedToken(
  code: string,
  redirectUri: string,
  appId: string,
  appSecret: string
): Promise<string> {
  const exchangeUrl = new URL(
    `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`
  );
  exchangeUrl.searchParams.set('client_id', appId);
  exchangeUrl.searchParams.set('client_secret', appSecret);
  exchangeUrl.searchParams.set('redirect_uri', redirectUri);
  exchangeUrl.searchParams.set('code', code);

  const codeResponse = await fetch(exchangeUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const codeBody = (await codeResponse
    .json()
    .catch(() => null)) as JsonObject | null;
  const shortLivedToken =
    typeof codeBody?.access_token === 'string' ? codeBody.access_token : '';
  if (!codeResponse.ok || !shortLivedToken) {
    throw new ChannelSetupError(
      'Meta could not complete authorization. Check the OAuth redirect URI and try again.',
      422
    );
  }

  const longLivedUrl = new URL(
    `https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`
  );
  longLivedUrl.searchParams.set('grant_type', 'fb_exchange_token');
  longLivedUrl.searchParams.set('client_id', appId);
  longLivedUrl.searchParams.set('client_secret', appSecret);
  longLivedUrl.searchParams.set('fb_exchange_token', shortLivedToken);

  const longLivedResponse = await fetch(longLivedUrl, {
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  const longLivedBody = (await longLivedResponse
    .json()
    .catch(() => null)) as JsonObject | null;
  const longLivedTokenValue =
    typeof longLivedBody?.access_token === 'string'
      ? longLivedBody.access_token
      : '';
  if (!longLivedResponse.ok || !longLivedTokenValue) {
    throw new ChannelSetupError(
      'Meta could not extend the authorization. Please reconnect and try again.',
      422
    );
  }
  return longLivedTokenValue;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  let baseUrl: URL;
  try {
    baseUrl = publicBaseUrl(request);
  } catch (error) {
    return toErrorResponse(error);
  }

  const secure = baseUrl.protocol === 'https:';
  const callbackUrl = new URL(
    '/api/channels/meta/callback',
    baseUrl
  ).toString();
  const query = new URL(request.url).searchParams;
  const appSecret = process.env.META_APP_SECRET;
  const cookieValue = (await cookies()).get(META_OAUTH_COOKIE_NAME)?.value;
  const oauthState = appSecret
    ? verifyMetaOAuthState(cookieValue, appSecret)
    : null;
  if (!oauthState || query.get('state') !== oauthState.state) {
    return redirectToSettings(baseUrl, secure, 'failed', {
      meta_reason: 'invalid_state',
    });
  }

  if (query.has('error')) {
    return redirectToSettings(baseUrl, secure, 'cancelled');
  }

  const code = query.get('code');
  if (!code || code.length > 4096) {
    return redirectToSettings(baseUrl, secure, 'failed', {
      meta_reason: 'invalid_response',
    });
  }

  let accountContext;
  try {
    accountContext = await requireRole('admin');
  } catch (error) {
    return toErrorResponse(error);
  }
  if (
    accountContext.accountId !== oauthState.accountId ||
    accountContext.userId !== oauthState.userId
  ) {
    return redirectToSettings(baseUrl, secure, 'failed', {
      meta_reason: 'account_changed',
    });
  }

  const appId = process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID;
  if (!appId || !appSecret) {
    return redirectToSettings(baseUrl, secure, 'failed', {
      meta_reason: 'not_configured',
    });
  }

  try {
    const userToken = await exchangeCodeForLongLivedToken(
      code,
      callbackUrl,
      appId,
      appSecret
    );
    const fields = new URLSearchParams({
      fields: 'id,name,access_token,instagram_business_account{id,username}',
      limit: '100',
    });
    const pageResponse = await metaRequest(
      `me/accounts?${fields.toString()}`,
      userToken
    );
    const pages = Array.isArray(pageResponse.data)
      ? pageResponse.data.filter(isJsonObject)
      : [];
    if (pages.length === 0) {
      return redirectToSettings(baseUrl, secure, 'failed', {
        meta_reason: 'no_pages',
      });
    }

    let connected = 0;
    let failed = 0;
    for (const page of pages) {
      const pageId = typeof page.id === 'string' ? page.id : '';
      const pageToken =
        typeof page.access_token === 'string' ? page.access_token : '';
      if (!/^\d{1,32}$/.test(pageId) || !pageToken) {
        failed += 1;
        continue;
      }

      try {
        await connectMetaAccount({
          accountId: accountContext.accountId,
          userId: accountContext.userId,
          platform: 'facebook',
          externalAccountId: pageId,
          accessToken: pageToken,
        });
        connected += 1;
      } catch (error) {
        failed += 1;
        console.error('[meta-oauth] Page connection failed:', {
          pageId,
          error: error instanceof Error ? error.message : error,
        });
      }

      const instagram = page.instagram_business_account;
      const instagramId =
        isJsonObject(instagram) && typeof instagram.id === 'string'
          ? instagram.id
          : '';
      if (instagramId && /^\d{1,32}$/.test(instagramId)) {
        try {
          await connectMetaAccount({
            accountId: accountContext.accountId,
            userId: accountContext.userId,
            platform: 'instagram',
            externalAccountId: instagramId,
            accessToken: pageToken,
          });
          connected += 1;
        } catch (error) {
          failed += 1;
          console.error('[meta-oauth] Instagram connection failed:', {
            instagramId,
            error: error instanceof Error ? error.message : error,
          });
        }
      }
    }

    if (connected === 0) {
      return redirectToSettings(baseUrl, secure, 'failed', {
        meta_reason: 'connect_failed',
        meta_failed: String(failed),
      });
    }
    return redirectToSettings(baseUrl, secure, 'success', {
      meta_connected: String(connected),
      meta_failed: String(failed),
    });
  } catch (error) {
    console.error('[meta-oauth] Authorization callback failed:', error);
    return redirectToSettings(baseUrl, secure, 'failed', {
      meta_reason: 'connect_failed',
    });
  }
}
