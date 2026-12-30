import {
  encryptChannelSecret,
  getChannelAdminClient,
} from '@/lib/channels/server';
import type { ChannelConnection, ChannelPlatform } from '@/types';

const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || 'v23.0';

export type JsonObject = Record<string, unknown>;

export class ChannelSetupError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function metaRequest(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<JsonObject> {
  const response = await fetch(
    `https://graph.facebook.com/${META_GRAPH_VERSION}/${path}`,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...init?.headers,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    }
  );
  const body = (await response.json().catch(() => null)) as JsonObject | null;
  if (!response.ok || !body) {
    const providerMessage =
      typeof body?.error === 'object' && body.error !== null
        ? (body.error as JsonObject).message
        : null;
    throw new ChannelSetupError(
      typeof providerMessage === 'string'
        ? providerMessage
        : 'Meta could not verify this account or subscribe it to webhooks',
      422
    );
  }
  return body;
}

export async function connectMetaAccount(params: {
  accountId: string;
  userId: string;
  platform: Exclude<ChannelPlatform, 'telegram'>;
  externalAccountId: string;
  accessToken: string;
}): Promise<ChannelConnection> {
  const { accountId, userId, platform, externalAccountId, accessToken } =
    params;
  const fields = platform === 'facebook' ? 'id,name' : 'id,username';
  const account = await metaRequest(
    `${encodeURIComponent(externalAccountId)}?fields=${fields}`,
    accessToken
  );
  const verifiedId = String(account.id ?? '');
  if (verifiedId !== externalAccountId) {
    throw new Error(
      'Meta returned a different account ID than the one provided'
    );
  }

  const subscribedFields =
    platform === 'facebook'
      ? 'messages,messaging_postbacks,feed'
      : 'messages,comments,mentions';
  await metaRequest(
    `${encodeURIComponent(externalAccountId)}/subscribed_apps`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        subscribed_fields: subscribedFields,
      }).toString(),
    }
  );

  const displayName =
    (typeof account.name === 'string' && account.name) ||
    (typeof account.username === 'string' && account.username) ||
    `${platform === 'facebook' ? 'Facebook Page' : 'Instagram account'} ${verifiedId}`;

  const { data, error } = await getChannelAdminClient()
    .from('channel_connections')
    .upsert(
      {
        account_id: accountId,
        user_id: userId,
        platform,
        external_account_id: externalAccountId,
        display_name: displayName,
        access_token_encrypted: encryptChannelSecret(accessToken),
        webhook_secret_encrypted: null,
        status: 'connected',
        metadata: {
          username:
            typeof account.username === 'string' ? account.username : null,
          subscribed_fields: subscribedFields.split(','),
          webhook_subscription_status: 'subscribed',
        },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'account_id,platform,external_account_id' }
    )
    .select(
      'id, account_id, platform, external_account_id, display_name, status, metadata, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    throw new Error(
      `Could not save the Meta connection: ${error?.message ?? 'no row returned'}`
    );
  }
  return data as ChannelConnection;
}
