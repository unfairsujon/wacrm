'use client';

import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

type PushState =
  'loading' | 'unavailable' | 'unsupported' | 'off' | 'on' | 'denied' | 'error';

function decodeVapidKey(value: string): ArrayBuffer {
  const padded = value + '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return buffer;
}

async function saveSubscription(subscription: PushSubscription) {
  const response = await fetch('/api/notifications/push-subscription', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error ?? 'Could not save notification settings');
  }
}

export function PushNotificationControl() {
  const [state, setState] = useState<PushState>('loading');
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [subscription, setSubscription] = useState<PushSubscription | null>(
    null
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      if (
        !('serviceWorker' in navigator) ||
        !('PushManager' in window) ||
        !('Notification' in window)
      ) {
        setState('unsupported');
        return;
      }

      try {
        const response = await fetch('/api/notifications/push-subscription', {
          cache: 'no-store',
        });
        if (!response.ok)
          throw new Error('Could not load notification settings');
        const config = await response.json();
        if (!active) return;
        if (!config.configured || typeof config.publicKey !== 'string') {
          setState('unavailable');
          return;
        }
        setPublicKey(config.publicKey);

        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
        const existing = await registration.pushManager.getSubscription();
        if (existing) {
          await saveSubscription(existing);
          if (active) {
            setSubscription(existing);
            setState('on');
          }
        } else if (active) {
          setState(Notification.permission === 'denied' ? 'denied' : 'off');
        }
      } catch (error) {
        console.error(
          '[push] failed to initialize browser notifications:',
          error
        );
        if (active) setState('error');
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const enable = async () => {
    if (!publicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none',
      });
      const nextSubscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(publicKey),
        }));
      await saveSubscription(nextSubscription);
      setSubscription(nextSubscription);
      setState('on');
    } catch (error) {
      console.error('[push] could not enable browser notifications:', error);
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!subscription) return;
    setBusy(true);
    try {
      const response = await fetch('/api/notifications/push-subscription', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(
          result.error ?? 'Could not remove notification settings'
        );
      }
      await subscription.unsubscribe();
      setSubscription(null);
      setState('off');
    } catch (error) {
      console.error('[push] could not disable browser notifications:', error);
      setState('error');
    } finally {
      setBusy(false);
    }
  };

  const description: Record<PushState, string> = {
    loading: 'Checking browser notification support…',
    unavailable:
      'Push notifications need VAPID keys configured by the administrator.',
    unsupported: 'This browser does not support push notifications.',
    off: 'Get an alert when a customer sends a message, even when the app is in the background. On iPhone or iPad, install the app to your Home Screen first.',
    on: 'Customer message alerts are enabled for this browser or installed app.',
    denied:
      'Notifications are blocked in browser settings. Allow them there, then try again.',
    error:
      'Notification settings could not be loaded. Check your connection and retry.',
  };

  return (
    <section className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <div className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
          {state === 'on' ? (
            <Bell className="size-5" />
          ) : (
            <BellOff className="size-5" />
          )}
        </div>
        <div className="min-w-0">
          <h2 className="text-foreground text-sm font-semibold">
            Browser and mobile push notifications
          </h2>
          <p className="text-muted-foreground mt-1 text-xs leading-5">
            {description[state]}
          </p>
        </div>
      </div>
      {state === 'on' ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={disable}
          className="min-h-11 w-full shrink-0 sm:w-auto"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <BellOff className="size-4" />
          )}
          Turn off
        </Button>
      ) : (
        <Button
          type="button"
          disabled={
            busy ||
            state === 'loading' ||
            state === 'unavailable' ||
            state === 'unsupported' ||
            state === 'denied'
          }
          onClick={state === 'error' ? () => window.location.reload() : enable}
          className="min-h-11 w-full shrink-0 sm:w-auto"
        >
          {busy || state === 'loading' ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Bell className="size-4" />
          )}
          {state === 'error' ? 'Retry' : 'Turn on notifications'}
        </Button>
      )}
    </section>
  );
}
