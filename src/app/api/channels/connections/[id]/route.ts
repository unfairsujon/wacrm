import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  decryptChannelSecret,
  getChannelAdminClient,
} from '@/lib/channels/server';

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { accountId } = await requireRole('admin');
    const { id } = await params;
    const db = getChannelAdminClient();
    const { data: connection, error: lookupError } = await db
      .from('channel_connections')
      .select('id, platform, access_token_encrypted')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (lookupError) {
      console.error(
        '[channels] connection lookup failed:',
        lookupError.message
      );
      return NextResponse.json(
        { error: 'Could not load channel connection' },
        { status: 500 }
      );
    }
    if (!connection) {
      return NextResponse.json(
        { error: 'Connection not found' },
        { status: 404 }
      );
    }

    if (connection.platform === 'telegram') {
      const token = decryptChannelSecret(connection.access_token_encrypted);
      const response = await fetch(
        `https://api.telegram.org/bot${token}/deleteWebhook`,
        {
          method: 'POST',
          signal: AbortSignal.timeout(15_000),
        }
      );
      const result = (await response.json().catch(() => null)) as {
        ok?: boolean;
        description?: string;
      } | null;
      if (!response.ok || result?.ok !== true) {
        return NextResponse.json(
          { error: result?.description ?? 'Could not remove Telegram webhook' },
          { status: 502 }
        );
      }
    }

    const { error } = await db
      .from('channel_connections')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId);

    if (error) {
      console.error('[channels] connection deletion failed:', error.message);
      return NextResponse.json(
        { error: 'Could not disconnect channel' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
