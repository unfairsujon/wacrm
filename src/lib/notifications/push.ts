import {
  buildPushPayload,
  type PushMessage,
  type PushSubscription,
  type VapidKeys,
} from '@block65/webcrypto-web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

interface StoredPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface InboundMessagePush {
  conversationId: string;
}

export function getPushConfiguration() {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return null;

  return {
    publicKey: VAPID_PUBLIC_KEY,
    vapid: {
      subject: VAPID_SUBJECT,
      publicKey: VAPID_PUBLIC_KEY,
      privateKey: VAPID_PRIVATE_KEY,
    } satisfies VapidKeys,
  };
}

export function buildInboundMessagePush(
  notification: InboundMessagePush
): PushMessage {
  return {
    data: JSON.stringify({
      // Avoid exposing customer names or message contents on lock screens.
      title: 'New customer message',
      body: 'Open your inbox to reply.',
      icon: '/icons/pwa-192.png',
      badge: '/icons/pwa-192.png',
      tag: `conversation-${notification.conversationId}`,
      url: `/inbox?c=${encodeURIComponent(notification.conversationId)}`,
    }),
    options: { ttl: 60 },
  };
}

export async function sendInboundMessagePushes(
  supabase: SupabaseClient,
  accountId: string,
  notification: InboundMessagePush
): Promise<void> {
  const config = getPushConfiguration();
  if (!config) return;

  const { data: subscriptions, error } = await supabase
    .from('push_subscriptions')
    .select('endpoint, p256dh, auth')
    .eq('account_id', accountId);

  if (error) {
    console.error('[push] failed to load subscriptions:', error.message);
    return;
  }

  const message = buildInboundMessagePush(notification);
  const rows = (subscriptions ?? []) as StoredPushSubscription[];
  const sendOne = async (stored: StoredPushSubscription) => {
    try {
      const subscription: PushSubscription = {
        endpoint: stored.endpoint,
        expirationTime: null,
        keys: { p256dh: stored.p256dh, auth: stored.auth },
      };
      const request = await buildPushPayload(
        message,
        subscription,
        config.vapid
      );
      const response = await fetch(stored.endpoint, {
        ...request,
        redirect: 'error',
      });
      if (response.ok) return;

      if (response.status === 404 || response.status === 410) {
        const { error: deleteError } = await supabase
          .from('push_subscriptions')
          .delete()
          .eq('endpoint', stored.endpoint);
        if (deleteError) {
          console.warn(
            '[push] failed to remove expired subscription:',
            deleteError.message
          );
        }
      } else {
        console.warn('[push] delivery rejected:', response.status);
      }
    } catch (error) {
      console.warn(
        '[push] delivery failed:',
        error instanceof Error ? error.name : 'unknown error'
      );
    }
  };

  for (let index = 0; index < rows.length; index += 20) {
    await Promise.all(rows.slice(index, index + 20).map(sendOne));
  }
}
