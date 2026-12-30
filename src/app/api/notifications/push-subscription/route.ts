import {
  createClient as createSupabaseClient,
  type SupabaseClient,
} from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getPushConfiguration } from '@/lib/notifications/push';

type PushSubscriptionRow = Record<string, unknown> & {
  endpoint: string;
  account_id: string;
  user_id: string;
  p256dh: string;
  auth: string;
  created_at: string;
  updated_at: string;
};

type PushSubscriptionDatabase = {
  public: {
    Tables: {
      push_subscriptions: {
        Row: PushSubscriptionRow;
        Insert: Omit<PushSubscriptionRow, 'created_at'> & {
          created_at?: string;
        };
        Update: Partial<PushSubscriptionRow>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

let adminClient: SupabaseClient<PushSubscriptionDatabase> | null = null;

function getAdminClient() {
  if (!adminClient) {
    adminClient = createSupabaseClient<PushSubscriptionDatabase>(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
  }
  return adminClient;
}

function parseSubscription(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const subscription = value as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  };
  if (
    typeof subscription.endpoint !== 'string' ||
    subscription.endpoint.length > 2048 ||
    typeof subscription.keys?.p256dh !== 'string' ||
    typeof subscription.keys.auth !== 'string'
  ) {
    return null;
  }

  let endpoint: URL;
  try {
    endpoint = new URL(subscription.endpoint);
  } catch {
    return null;
  }
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    (endpoint.port && endpoint.port !== '443') ||
    !(
      endpoint.hostname === 'fcm.googleapis.com' ||
      endpoint.hostname === 'updates.push.services.mozilla.com' ||
      endpoint.hostname === 'web.push.apple.com' ||
      endpoint.hostname.endsWith('.notify.windows.com')
    ) ||
    !/^[A-Za-z0-9_-]{20,200}$/.test(subscription.keys.p256dh) ||
    !/^[A-Za-z0-9_-]{12,100}$/.test(subscription.keys.auth)
  ) {
    return null;
  }
  return {
    endpoint: endpoint.toString(),
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
  };
}

export async function GET() {
  try {
    await requireRole('viewer');
    const configuration = getPushConfiguration();
    return NextResponse.json({
      configured: !!configuration,
      publicKey: configuration?.publicKey ?? null,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('viewer');
    if (!getPushConfiguration()) {
      return NextResponse.json(
        { error: 'Browser push notifications are not configured' },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => null);
    const subscription = parseSubscription(body);
    if (!subscription) {
      return NextResponse.json(
        { error: 'A valid browser push subscription is required' },
        { status: 400 }
      );
    }

    const { error } = await getAdminClient()
      .from('push_subscriptions')
      .upsert(
        {
          ...subscription,
          account_id: accountId,
          user_id: userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'endpoint' }
      );

    if (error) {
      console.error('[push-subscription] save failed:', error.message);
      return NextResponse.json(
        { error: 'Could not save notification settings' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { accountId, userId } = await requireRole('viewer');
    const body = await request.json().catch(() => null);
    const subscription = parseSubscription(body);
    if (!subscription) {
      return NextResponse.json(
        { error: 'A valid browser push subscription is required' },
        { status: 400 }
      );
    }

    const { error } = await getAdminClient()
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', subscription.endpoint)
      .eq('account_id', accountId)
      .eq('user_id', userId);

    if (error) {
      console.error('[push-subscription] delete failed:', error.message);
      return NextResponse.json(
        { error: 'Could not remove notification settings' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
