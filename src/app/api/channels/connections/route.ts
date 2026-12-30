import { NextResponse } from 'next/server';
import { randomBytes, randomUUID } from 'node:crypto';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  encryptChannelSecret,
  getChannelAdminClient,
} from '@/lib/channels/server';
import {
  ChannelSetupError,
  connectMetaAccount,
} from '@/lib/channels/meta-connection';
import type { ChannelConnection, ChannelPlatform } from '@/types';

const SAFE_CONNECTION_FIELDS =
  'id, account_id, platform, external_account_id, display_name, status, metadata, created_at, updated_at';

type JsonObject = Record<string, unknown>;

function textField(body: JsonObject, name: string): string {
  return typeof body[name] === 'string' ? (body[name] as string).trim() : '';
}

function siteBaseUrl(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return (configured || new URL(request.url).origin).replace(/\/+$/, '');
}

async function connectTelegramBot(params: {
  request: Request;
  accountId: string;
  userId: string;
  token: string;
}) {
  const { request, accountId, userId, token } = params;
  const getMeResponse = await fetch(
    `https://api.telegram.org/bot${token}/getMe`,
    {
      signal: AbortSignal.timeout(15_000),
    }
  );
  const getMe = (await getMeResponse.json().catch(() => null)) as {
    ok?: boolean;
    result?: { id?: number; username?: string; first_name?: string };
  } | null;
  if (
    !getMeResponse.ok ||
    getMe?.ok !== true ||
    getMe.result?.id === undefined
  ) {
    throw new ChannelSetupError(
      'Telegram could not verify this bot token',
      422
    );
  }

  const siteUrl = new URL(siteBaseUrl(request));
  if (siteUrl.protocol !== 'https:') {
    throw new ChannelSetupError(
      'Telegram webhooks require an HTTPS deployment URL',
      422
    );
  }

  const botId = String(getMe.result.id);
  const db = getChannelAdminClient();
  const { data: existing, error: lookupError } = await db
    .from('channel_connections')
    .select('id, account_id')
    .eq('platform', 'telegram')
    .eq('external_account_id', botId)
    .maybeSingle();
  if (lookupError)
    throw new Error(
      `Could not read Telegram connection: ${lookupError.message}`
    );
  if (existing && existing.account_id !== accountId) {
    throw new ChannelSetupError(
      'This Telegram bot is already connected to another workspace',
      409
    );
  }

  const id = (existing?.id as string | undefined) ?? randomUUID();
  const webhookSecret = randomBytes(32).toString('base64url');
  const connectionValues = {
    id,
    account_id: accountId,
    user_id: userId,
    platform: 'telegram',
    external_account_id: botId,
    display_name: getMe.result.username
      ? `@${getMe.result.username}`
      : getMe.result.first_name || `Telegram bot ${botId}`,
    access_token_encrypted: encryptChannelSecret(token),
    webhook_secret_encrypted: encryptChannelSecret(webhookSecret),
    status: 'disconnected',
    metadata: { username: getMe.result.username ?? null },
    updated_at: new Date().toISOString(),
  };
  const { error: saveError } = await db
    .from('channel_connections')
    .upsert(connectionValues, {
      onConflict: 'account_id,platform,external_account_id',
    });
  if (saveError?.code === '23505') {
    throw new ChannelSetupError(
      'This Telegram bot is already connected to another workspace',
      409
    );
  }
  if (saveError)
    throw new Error(`Could not save Telegram connection: ${saveError.message}`);

  const webhookUrl = new URL(`/api/channels/telegram/${id}`, siteUrl);
  const setWebhookResponse = await fetch(
    `https://api.telegram.org/bot${token}/setWebhook`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl.toString(),
        secret_token: webhookSecret,
        allowed_updates: ['message'],
        drop_pending_updates: false,
      }),
      signal: AbortSignal.timeout(15_000),
    }
  );
  const setWebhook = (await setWebhookResponse.json().catch(() => null)) as {
    ok?: boolean;
    description?: string;
  } | null;
  if (!setWebhookResponse.ok || setWebhook?.ok !== true) {
    throw new ChannelSetupError(
      setWebhook?.description ?? 'Telegram could not register the webhook',
      502
    );
  }

  const { data, error } = await db
    .from('channel_connections')
    .update({
      status: 'connected',
      metadata: {
        username: getMe.result.username ?? null,
        webhook_url: webhookUrl.toString(),
        webhook_registered_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('account_id', accountId)
    .select(SAFE_CONNECTION_FIELDS)
    .single();

  if (error || !data) {
    await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    throw new Error(
      `Could not activate Telegram connection: ${error?.message ?? 'no row returned'}`
    );
  }
  return data as ChannelConnection;
}

export async function GET(request: Request) {
  try {
    const { accountId } = await requireRole('admin');
    const { data, error } = await getChannelAdminClient()
      .from('channel_connections')
      .select(SAFE_CONNECTION_FIELDS)
      .eq('account_id', accountId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[channels] connection list failed:', error.message);
      return NextResponse.json(
        { error: 'Could not load channel connections' },
        { status: 500 }
      );
    }

    const baseUrl = siteBaseUrl(request);
    return NextResponse.json({
      connections: data ?? [],
      meta: {
        callbackUrl: `${baseUrl}/api/whatsapp/webhook`,
        verifyTokenConfigured: Boolean(process.env.META_WEBHOOK_VERIFY_TOKEN),
        signatureConfigured: Boolean(process.env.META_APP_SECRET),
        metaOAuthConfigured: Boolean(
          (process.env.META_APP_ID || process.env.NEXT_PUBLIC_META_APP_ID) &&
          process.env.META_APP_SECRET
        ),
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as JsonObject | null;
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const platform = textField(body, 'platform') as ChannelPlatform;
    const accessToken = textField(body, 'access_token');
    if (!['facebook', 'instagram', 'telegram'].includes(platform)) {
      return NextResponse.json(
        { error: 'Unsupported channel' },
        { status: 400 }
      );
    }
    if (!accessToken || accessToken.length > 5000) {
      return NextResponse.json(
        { error: 'A valid access token is required' },
        { status: 400 }
      );
    }
    if (
      platform === 'telegram' &&
      !/^\d+:[A-Za-z0-9_-]{20,}$/.test(accessToken)
    ) {
      return NextResponse.json(
        { error: 'Enter a valid token from BotFather' },
        { status: 400 }
      );
    }

    let connection: ChannelConnection;
    if (platform === 'telegram') {
      connection = await connectTelegramBot({
        request,
        accountId,
        userId,
        token: accessToken,
      });
    } else {
      const externalAccountId = textField(body, 'external_account_id');
      if (!/^\d{1,32}$/.test(externalAccountId)) {
        return NextResponse.json(
          { error: 'Enter a valid Page or Instagram account ID' },
          { status: 400 }
        );
      }
      connection = await connectMetaAccount({
        accountId,
        userId,
        platform,
        externalAccountId,
        accessToken,
      });
    }

    return NextResponse.json({ connection }, { status: 201 });
  } catch (error) {
    if (error instanceof ChannelSetupError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    return toErrorResponse(error);
  }
}
