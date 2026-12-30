'use client';

import { useState, useEffect, useCallback } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';

// ------------------------------------------------------------
// Account AI status is the same for every conversation, so cache it per
// account and reuse it across thread switches instead of hitting
// /api/ai/config every time the agent opens a chat.
//
// Keyed by accountId (a multi-account user switching workspaces must not
// see the previous account's status), and only *successful* fetches are
// cached — a transient failure returns a default without poisoning the
// cache, so it retries on the next thread open rather than hiding the
// banner for the whole session.
// ------------------------------------------------------------
interface AiAccountStatus {
  autoReplyOn: boolean;
}
const statusCache = new Map<string, AiAccountStatus>();

async function fetchAiAccountStatus(
  accountId: string
): Promise<AiAccountStatus> {
  const cached = statusCache.get(accountId);
  if (cached) return cached;
  try {
    const res = await fetch('/api/ai/config', { cache: 'no-store' });
    if (!res.ok) return { autoReplyOn: false }; // don't cache a transient failure
    const j = await res.json();
    const status = {
      // AI auto-reply is "live" only when configured, the master switch
      // is on, and the inbound bot is enabled.
      autoReplyOn: !!(j?.configured && j?.is_active && j?.auto_reply_enabled),
    };
    statusCache.set(accountId, status);
    return status;
  } catch {
    return { autoReplyOn: false }; // don't cache
  }
}

interface AiThreadBannerProps {
  conversationId: string;
  /** `conversations.ai_autoreply_disabled` — bot paused on this thread. */
  disabled: boolean;
  /** `conversations.ai_handoff_summary` — note the bot left on handoff. */
  handoffSummary?: string | null;
  /** Current assignee; when a human owns the thread the bot won't run,
   *  so the "AI active" banner is suppressed. */
  assignedAgentId?: string | null;
  /** Called after a successful toggle so the parent can patch its local
   *  conversation state (the realtime UPDATE also arrives, but this keeps
   *  the banner instant). */
  onChange?: (patch: {
    ai_autoreply_disabled: boolean;
    assigned_agent_id?: string | null;
  }) => void;
}

/**
 * Inbox banner that controls AI replies for the selected customer.
 * Renders nothing when the account has no auto-reply configured, or when
 * the account-level auto-reply feature is off.
 */
export function AiThreadBanner({
  conversationId,
  disabled,
  handoffSummary,
  assignedAgentId,
  onChange,
}: AiThreadBannerProps) {
  const t = useTranslations('Inbox.aiBanner');
  const { accountId } = useAuth();
  const [autoReplyOn, setAutoReplyOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const paused = disabled;

  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    fetchAiAccountStatus(accountId).then(
      (s) => alive && setAutoReplyOn(s.autoReplyOn)
    );
    return () => {
      alive = false;
    };
  }, [accountId]);

  const toggle = useCallback(
    async (nextPaused: boolean) => {
      setBusy(true);
      try {
        const res = await fetch(`/api/ai/autoreply/${conversationId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: nextPaused, assign_to_me: false }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          toast.error(j?.error ?? t('updateError'));
          return;
        }
        onChange?.({
          ai_autoreply_disabled: nextPaused,
          ...(!nextPaused ? { assigned_agent_id: null } : {}),
        });
        toast.success(nextPaused ? t('paused') : t('resumed'));
      } catch {
        toast.error(t('networkError'));
      } finally {
        setBusy(false);
      }
    },
    [conversationId, onChange, t]
  );

  // Account has no auto-reply → nothing to control. (Still loading → nothing.)
  if (!autoReplyOn) return null;

  const replying = !paused && !assignedAgentId;
  const statusText = paused
    ? t('pausedTitle')
    : assignedAgentId
      ? t('assignedTitle')
      : t('activeText');

  return (
    <Banner tone={replying ? 'primary' : 'muted'}>
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <Sparkles className="text-primary mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
        <div className="min-w-0">
          <p className="text-foreground truncate font-medium">{statusText}</p>
          {paused && handoffSummary && (
            <p
              className="text-muted-foreground truncate"
              title={handoffSummary}
            >
              {handoffSummary}
            </p>
          )}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={replying}
        aria-label={replying ? t('turnOff') : t('turnOn')}
        onClick={() => toggle(replying)}
        disabled={busy}
        className="border-border bg-card text-foreground hover:bg-muted inline-flex min-h-9 flex-shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60"
      >
        {busy ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'relative h-5 w-9 rounded-full transition-colors',
              replying ? 'bg-primary' : 'bg-muted-foreground/40'
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform',
                replying ? 'translate-x-4' : 'translate-x-0.5'
              )}
            />
          </span>
        )}
        <span>{replying ? t('on') : t('off')}</span>
      </button>
    </Banner>
  );
}

function Banner({
  tone,
  children,
}: {
  tone: 'primary' | 'muted';
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-3 border-b px-3 py-2 text-xs sm:px-4',
        tone === 'primary'
          ? 'border-primary/20 bg-primary/5'
          : 'border-border bg-muted/40'
      )}
    >
      {children}
    </div>
  );
}
