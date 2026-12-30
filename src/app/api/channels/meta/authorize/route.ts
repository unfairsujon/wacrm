import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  createMetaAuthorizationUrl,
  META_OAUTH_COOKIE_NAME,
  META_OAUTH_COOKIE_PATH,
  signMetaOAuthState,
} from '@/lib/channels/meta-oauth';

const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v23.0';
const OAUTH_STATE_LIFETIME_SECONDS = 10 * 60;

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

export async function GET(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin');
    const appId =
      process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID;
    const appSecret = process.env.META_APP_SECRET;
    const configId = process.env.META_PAGES_INSTAGRAM_CONFIG_ID;
    if (!appId || !appSecret || !configId) {
      return NextResponse.json(
        { error: 'Meta OAuth is not configured on this deployment' },
        { status: 503 }
      );
    }

    const baseUrl = publicBaseUrl(request);
    const redirectUri = new URL(
      '/api/channels/meta/callback',
      baseUrl
    ).toString();
    const state = randomBytes(32).toString('base64url');
    const cookie = signMetaOAuthState(
      {
        state,
        accountId,
        userId,
        expiresAt: Date.now() + OAUTH_STATE_LIFETIME_SECONDS * 1000,
      },
      appSecret
    );
    const authorizationUrl = createMetaAuthorizationUrl({
      appId,
      configId,
      redirectUri,
      state,
      graphVersion: META_GRAPH_VERSION,
    }).toString();
    const response = NextResponse.json(
      { authorizationUrl },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    response.cookies.set(META_OAUTH_COOKIE_NAME, cookie, {
      httpOnly: true,
      secure: baseUrl.protocol === 'https:',
      sameSite: 'lax',
      path: META_OAUTH_COOKIE_PATH,
      maxAge: OAUTH_STATE_LIFETIME_SECONDS,
    });
    return response;
  } catch (error) {
    return toErrorResponse(error);
  }
}
