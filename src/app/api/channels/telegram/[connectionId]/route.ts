import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import {
  decryptChannelSecret,
  getChannelAdminClient,
  persistChannelInboundEvent,
} from '@/lib/channels/server';
import { parseTelegramMessage } from '@/lib/channels/events';
import { dispatchPersistedChannelInbound } from '@/lib/channels/dispatch';
import { processDueAiRepliesAfterGrace } from '@/lib/ai/reply-queue';

export const maxDuration = 60;

type Params = { params: Promise<{ connectionId: string }> };

function secretsMatch(expected: string, actual: string | null): boolean {
  if (!actual) return false;
  const expectedBytes = Buffer.from(expected);
  const actualBytes = Buffer.from(actual);
  return (
    expectedBytes.length === actualBytes.length &&
    timingSafeEqual(expectedBytes, actualBytes)
  );
}

export async function POST(request: Request, { params }: Params) {
  const { connectionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(connectionId)) {
    return NextResponse.json({ error: 'Unknown webhook' }, { status: 404 });
  }

  const { data: connection, error } = await getChannelAdminClient()
    .from('channel_connections')
    .select(
      'id, account_id, user_id, platform, external_account_id, display_name, access_token_encrypted, webhook_secret_encrypted, status, metadata'
    )
    .eq('id', connectionId)
    .eq('platform', 'telegram')
    .eq('status', 'connected')
    .maybeSingle();

  if (error) {
    console.error(
      '[channels] Telegram connection lookup failed:',
      error.message
    );
    return NextResponse.json({ error: 'Webhook unavailable' }, { status: 500 });
  }
  if (!connection?.webhook_secret_encrypted) {
    return NextResponse.json({ error: 'Unknown webhook' }, { status: 404 });
  }

  const expectedSecret = decryptChannelSecret(
    connection.webhook_secret_encrypted
  );
  if (
    !secretsMatch(
      expectedSecret,
      request.headers.get('x-telegram-bot-api-secret-token')
    )
  ) {
    return NextResponse.json(
      { error: 'Invalid webhook secret' },
      { status: 401 }
    );
  }

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > 1_000_000) {
    return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
  }

  let update: unknown;
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const event = parseTelegramMessage(update);
  if (!event) return NextResponse.json({ status: 'ignored' });

  try {
    const persisted = await persistChannelInboundEvent(connection, event);
    after(async () => {
      try {
        const queuedAt = await dispatchPersistedChannelInbound({
          connection,
          event,
          persisted,
        });
        if (queuedAt) await processDueAiRepliesAfterGrace(queuedAt);
      } catch (dispatchError) {
        console.error(
          '[channels] Telegram inbound dispatch failed:',
          dispatchError
        );
      }
    });
    return NextResponse.json({ status: 'received' });
  } catch (processingError) {
    console.error(
      '[channels] Telegram update processing failed:',
      processingError
    );
    return NextResponse.json(
      { error: 'Could not process update' },
      { status: 500 }
    );
  }
}
