'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Loader2,
  PlugZap,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/hooks/use-auth';
import type { ChannelConnection, ChannelPlatform } from '@/types';
import { SettingsPanelHead } from './settings-panel-head';

interface ConnectionListResponse {
  connections: ChannelConnection[];
  meta: {
    callbackUrl: string;
    verifyTokenConfigured: boolean;
    signatureConfigured: boolean;
    metaOAuthConfigured: boolean;
  };
}

const PLATFORMS: ChannelPlatform[] = ['facebook', 'instagram', 'telegram'];

function platformLabel(platform: ChannelPlatform): string {
  return {
    facebook: 'Facebook Messenger',
    instagram: 'Instagram',
    telegram: 'Telegram',
  }[platform];
}

export function ChannelsSettings() {
  const t = useTranslations('Settings.channels');
  const { canEditSettings } = useAuth();
  const [connections, setConnections] = useState<ChannelConnection[]>([]);
  const [meta, setMeta] = useState<ConnectionListResponse['meta'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connectingMeta, setConnectingMeta] = useState(false);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [platform, setPlatform] = useState<ChannelPlatform>('facebook');
  const [accountId, setAccountId] = useState('');
  const [token, setToken] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/channels/connections', {
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => ({}))) as
        ConnectionListResponse | { error?: string };
      if (!response.ok) {
        throw new Error('error' in payload ? payload.error : t('loadFailed'));
      }
      const data = payload as ConnectionListResponse;
      setConnections(data.connections);
      setMeta(data.meta);
    } catch (error) {
      console.error('[ChannelsSettings] load failed:', error);
      toast.error(error instanceof Error ? error.message : t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!canEditSettings) return;
    // The request updates state only after the asynchronous fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [canEditSettings, load]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const outcome = url.searchParams.get('meta_connect');
    if (!outcome) return;

    const connected = Number(url.searchParams.get('meta_connected') ?? 0);
    const failed = Number(url.searchParams.get('meta_failed') ?? 0);
    const reason = url.searchParams.get('meta_reason');
    if (outcome === 'success') {
      if (failed > 0) {
        toast.info(t('metaConnectedPartial', { connected, failed }));
      } else {
        toast.success(t('metaConnected', { count: connected }));
      }
    } else if (outcome === 'cancelled') {
      toast.info(t('metaCancelled'));
    } else if (reason === 'no_pages') {
      toast.error(t('metaNoPages'));
    } else if (reason === 'not_configured') {
      toast.error(t('metaOAuthMissing'));
    } else if (reason === 'account_changed') {
      toast.error(t('metaAccountChanged'));
    } else if (reason === 'invalid_state') {
      toast.error(t('metaStateExpired'));
    } else {
      toast.error(t('metaConnectFailed'));
    }

    for (const key of [
      'meta_connect',
      'meta_connected',
      'meta_failed',
      'meta_reason',
    ]) {
      url.searchParams.delete(key);
    }
    window.history.replaceState(
      window.history.state,
      '',
      `${url.pathname}${url.search}${url.hash}`
    );
  }, [t]);

  async function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch('/api/channels/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform,
          access_token: token,
          ...(platform === 'telegram'
            ? {}
            : { external_account_id: accountId }),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        connection?: ChannelConnection;
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? t('connectFailed'));
      toast.success(
        t('connectedMessage', {
          name: payload.connection?.display_name ?? platformLabel(platform),
        })
      );
      setToken('');
      setAccountId('');
      await load();
    } catch (error) {
      console.error('[ChannelsSettings] connection failed:', error);
      toast.error(error instanceof Error ? error.message : t('connectFailed'));
    } finally {
      setSaving(false);
    }
  }

  async function connectMeta() {
    setConnectingMeta(true);
    try {
      const response = await fetch('/api/channels/meta/authorize', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: AbortSignal.timeout(15_000),
      });
      const payload = (await response.json().catch(() => null)) as {
        authorizationUrl?: string;
        error?: string;
      } | null;
      if (!response.ok) {
        if (
          response.headers.get('cf-mitigated')?.toLowerCase() === 'challenge'
        ) {
          throw new Error(t('metaCloudflareBlocked'));
        }
        throw new Error(payload?.error ?? t('metaConnectFailed'));
      }
      if (!payload?.authorizationUrl) {
        throw new Error(t('metaConnectFailed'));
      }

      const authorizationUrl = new URL(payload.authorizationUrl);
      if (authorizationUrl.origin !== 'https://www.facebook.com') {
        throw new Error(t('metaConnectFailed'));
      }
      setConnectingMeta(false);
      window.location.assign(authorizationUrl.href);
    } catch (error) {
      console.error('[ChannelsSettings] Meta authorization failed:', error);
      const message =
        error instanceof Error && error.name === 'TimeoutError'
          ? t('metaRequestTimedOut')
          : error instanceof Error
            ? error.message
            : t('metaConnectFailed');
      toast.error(message);
      setConnectingMeta(false);
    }
  }

  async function disconnect(connection: ChannelConnection) {
    if (
      !window.confirm(t('confirmDisconnect', { name: connection.display_name }))
    ) {
      return;
    }
    setDisconnecting(connection.id);
    try {
      const response = await fetch(
        `/api/channels/connections/${connection.id}`,
        {
          method: 'DELETE',
        }
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? t('disconnectFailed'));
      setConnections((current) =>
        current.filter((item) => item.id !== connection.id)
      );
      toast.success(t('disconnected'));
    } catch (error) {
      console.error('[ChannelsSettings] disconnect failed:', error);
      toast.error(
        error instanceof Error ? error.message : t('disconnectFailed')
      );
    } finally {
      setDisconnecting(null);
    }
  }

  async function copyCallback() {
    if (!meta?.callbackUrl) return;
    try {
      await navigator.clipboard.writeText(meta.callbackUrl);
      toast.success(t('copied'));
    } catch (error) {
      console.error('[ChannelsSettings] callback copy failed:', error);
      toast.error(t('copyFailed'));
    }
  }

  if (!canEditSettings) {
    return (
      <Card>
        <CardContent className="text-muted-foreground py-8 text-sm">
          {t('adminOnly')}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <SettingsPanelHead title={t('title')} description={t('description')} />

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <PlugZap className="text-primary mt-0.5 size-5" />
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">{t('metaConnectTitle')}</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                {t('metaConnectDescription')}
              </p>
            </div>
          </div>
          <Button
            type="button"
            disabled={connectingMeta || !meta?.metaOAuthConfigured}
            onClick={() => void connectMeta()}
          >
            {connectingMeta ? (
              <Loader2 className="mr-2 size-4 animate-spin" />
            ) : (
              <PlugZap className="mr-2 size-4" />
            )}
            {connectingMeta ? t('metaConnecting') : t('metaConnectButton')}
          </Button>
          <p className="border-border bg-muted/40 text-muted-foreground rounded-lg border p-3 text-xs leading-relaxed">
            {meta?.metaOAuthConfigured
              ? t('metaOAuthHint')
              : t('metaOAuthMissing')}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <PlugZap className="text-primary mt-0.5 size-5" />
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">{t('metaWebhookTitle')}</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                {t('metaWebhookDescription')}
              </p>
              {meta ? (
                <>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge
                      variant={
                        meta.verifyTokenConfigured ? 'default' : 'secondary'
                      }
                    >
                      {t(
                        meta.verifyTokenConfigured
                          ? 'verifyReady'
                          : 'verifyMissing'
                      )}
                    </Badge>
                    <Badge
                      variant={
                        meta.signatureConfigured ? 'default' : 'secondary'
                      }
                    >
                      {t(
                        meta.signatureConfigured
                          ? 'signatureReady'
                          : 'signatureMissing'
                      )}
                    </Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <code className="bg-muted max-w-full overflow-x-auto rounded px-2 py-1 text-xs">
                      {meta.callbackUrl}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void copyCallback()}
                    >
                      <Copy className="mr-2 size-3.5" />
                      {t('copyCallback')}
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
          <p className="border-border bg-muted/40 text-muted-foreground rounded-lg border p-3 text-xs leading-relaxed">
            {t('metaRequirements')}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-5 p-5">
          <div>
            <h3 className="font-semibold">{t('connectTitle')}</h3>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('connectDescription')}
            </p>
          </div>

          <form onSubmit={connect} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="channel-platform">{t('platform')}</Label>
              <select
                id="channel-platform"
                value={platform}
                onChange={(event) =>
                  setPlatform(event.target.value as ChannelPlatform)
                }
                className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
              >
                {PLATFORMS.map((item) => (
                  <option key={item} value={item}>
                    {platformLabel(item)}
                  </option>
                ))}
              </select>
            </div>

            {platform !== 'telegram' ? (
              <div className="space-y-2">
                <Label htmlFor="channel-account-id">{t('accountId')}</Label>
                <Input
                  id="channel-account-id"
                  inputMode="numeric"
                  autoComplete="off"
                  value={accountId}
                  onChange={(event) => setAccountId(event.target.value)}
                  placeholder={t(
                    platform === 'facebook'
                      ? 'pageIdPlaceholder'
                      : 'instagramIdPlaceholder'
                  )}
                  required
                />
              </div>
            ) : null}

            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="channel-access-token">
                {t(platform === 'telegram' ? 'botToken' : 'accessToken')}
              </Label>
              <Input
                id="channel-access-token"
                type="password"
                autoComplete="new-password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder={t(
                  platform === 'telegram'
                    ? 'botTokenPlaceholder'
                    : 'tokenPlaceholder'
                )}
                required
              />
              <p className="text-muted-foreground text-xs">
                {t(platform === 'telegram' ? 'telegramHint' : 'metaTokenHint')}
              </p>
            </div>

            <div className="sm:col-span-2">
              <Button
                type="submit"
                disabled={
                  saving || !token || (platform !== 'telegram' && !accountId)
                }
              >
                {saving ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <PlugZap className="mr-2 size-4" />
                )}
                {saving ? t('connecting') : t('connect')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-5">
          <div>
            <h3 className="font-semibold">{t('connectedTitle')}</h3>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('connectedDescription')}
            </p>
          </div>
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="text-muted-foreground size-5 animate-spin" />
            </div>
          ) : connections.length === 0 ? (
            <p className="text-muted-foreground py-3 text-sm">{t('empty')}</p>
          ) : (
            <div className="divide-border divide-y">
              {connections.map((connection) => (
                <div
                  key={connection.id}
                  className="flex items-center gap-3 py-3 first:pt-1 last:pb-0"
                >
                  {connection.status === 'connected' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                  ) : (
                    <AlertCircle className="size-4 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {connection.display_name}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {platformLabel(connection.platform)} ·{' '}
                      {connection.external_account_id}
                    </p>
                  </div>
                  <Badge
                    variant={
                      connection.status === 'connected'
                        ? 'default'
                        : 'secondary'
                    }
                  >
                    {t(connection.status)}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t('disconnect')}
                    title={t('disconnect')}
                    disabled={disconnecting === connection.id}
                    onClick={() => void disconnect(connection)}
                  >
                    {disconnecting === connection.id ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <Trash2 className="text-destructive size-4" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
