// ============================================================
// Anti-ban / account-health protection for the WhatsApp Cloud API.
//
// Meta restricts numbers that look like spam: bursts of identical
// messages, sending to people who opted out, ignoring "quality"
// signals (blocks/reports), and blasting past the messaging tier.
// These helpers add the guard-rails the official API leaves to us:
//
//   * human-like pacing (random jitter) between bulk sends
//   * a per-number sliding-window rate limit for interactive sends
//   * opt-out keyword detection (STOP / বন্ধ …) so we never message
//     someone who asked us to stop
//   * circuit breaker: stop a bulk run when Meta signals spam/quality
//     limits instead of hammering the API
//   * friendly explanations for the Meta error codes that cause
//     "reply not delivered"
//
// NOTE: no software can guarantee a number is never banned. This
// reduces risk; template quality and consent still matter most.
// ============================================================

export interface AntiBanSettings {
  enabled: boolean
  /** Min/max pause between bulk (broadcast) sends, ms. */
  minDelayMs: number
  maxDelayMs: number
  /** Max template sends per rolling 24h per number (Meta tier 1 = 250). */
  dailyLimit: number
  /** Max interactive (agent/bot) messages per minute per number. */
  perMinuteLimit: number
}

export const DEFAULT_ANTI_BAN: AntiBanSettings = {
  enabled: true,
  minDelayMs: 1200,
  maxDelayMs: 3500,
  dailyLimit: 250,
  perMinuteLimit: 60,
}

export function resolveAntiBan(row: Record<string, unknown> | null | undefined): AntiBanSettings {
  const num = (v: unknown, d: number, min: number, max: number) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d
  }
  const minDelayMs = num(row?.anti_ban_min_delay_ms, DEFAULT_ANTI_BAN.minDelayMs, 0, 60_000)
  return {
    enabled: row?.anti_ban_enabled !== false,
    minDelayMs,
    maxDelayMs: Math.max(
      minDelayMs,
      num(row?.anti_ban_max_delay_ms, DEFAULT_ANTI_BAN.maxDelayMs, 0, 120_000),
    ),
    dailyLimit: num(row?.anti_ban_daily_limit, DEFAULT_ANTI_BAN.dailyLimit, 1, 100_000),
    perMinuteLimit: DEFAULT_ANTI_BAN.perMinuteLimit,
  }
}

export function jitterDelayMs(min: number, max: number, rand = Math.random): number {
  if (max <= min) return Math.max(0, min)
  return Math.floor(min + rand() * (max - min))
}

export const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve()

// ---------- opt-out handling ----------

const OPT_OUT = new Set([
  'stop', 'stop all', 'unsubscribe', 'cancel', 'opt out', 'optout', 'optout',
  'remove me', 'quit', 'end',
  'বন্ধ', 'বন্ধ করুন', 'আনসাবস্ক্রাইব', 'স্টপ',
])
const OPT_IN = new Set(['start', 'subscribe', 'unstop', 'শুরু'])

const norm = (t: string) =>
  t.trim().toLowerCase().replace(/[.!,]+$/g, '').replace(/\s+/g, ' ')

export function isOptOutMessage(text: string | null | undefined): boolean {
  return !!text && OPT_OUT.has(norm(text))
}
export function isOptInMessage(text: string | null | undefined): boolean {
  return !!text && OPT_IN.has(norm(text))
}

// ---------- per-number sliding-window limiter (in-memory) ----------

const windows = new Map<string, number[]>()

/** Returns true when the send is allowed (and records it). */
export function allowSend(key: string, limit: number, windowMs = 60_000, now = Date.now()): boolean {
  const arr = (windows.get(key) ?? []).filter((t) => now - t < windowMs)
  if (arr.length >= limit) {
    windows.set(key, arr)
    return false
  }
  arr.push(now)
  windows.set(key, arr)
  return true
}

// ---------- Meta error classification ----------

export type MetaErrorKind =
  | 'window_closed' // 131047 – 24h customer-service window expired
  | 'spam_limit' // 131048 – spam rate limit hit
  | 'ecosystem' // 131049 – Meta withheld marketing msg (low engagement)
  | 'pair_limit' // 131056 – too many msgs to the same user
  | 'rate_limit' // 130429 / 80007 – throughput limit
  | 'blocked' // 131026 – undeliverable / user blocked
  | 'other'

export function classifyMetaError(message: string): MetaErrorKind {
  if (/131047|re-?engagement|24 hours/i.test(message)) return 'window_closed'
  if (/131048|spam rate limit/i.test(message)) return 'spam_limit'
  if (/131049|healthy ecosystem/i.test(message)) return 'ecosystem'
  if (/131056|pair rate limit/i.test(message)) return 'pair_limit'
  if (/130429|80007|rate limit|too many/i.test(message)) return 'rate_limit'
  if (/131026|undeliverable|not a valid whatsapp/i.test(message)) return 'blocked'
  return 'other'
}

/** Errors after which continuing a bulk run risks the number. */
export function shouldAbortBulk(kind: MetaErrorKind): boolean {
  return kind === 'spam_limit' || kind === 'rate_limit' || kind === 'ecosystem'
}

export function friendlyMetaError(message: string): string {
  switch (classifyMetaError(message)) {
    case 'window_closed':
      return 'The 24-hour reply window has closed — WhatsApp only allows an approved template message now. Send a template instead.'
    case 'spam_limit':
      return 'WhatsApp spam rate limit hit. Pause sending for a while and review your message quality.'
    case 'ecosystem':
      return 'WhatsApp withheld this marketing message to protect the ecosystem (low engagement). Try a more relevant template.'
    case 'pair_limit':
      return 'Too many messages to this customer in a short time. Wait before sending again.'
    case 'rate_limit':
      return 'WhatsApp throughput limit reached. Slow down and retry shortly.'
    case 'blocked':
      return 'This number cannot receive WhatsApp messages (not on WhatsApp or has blocked you).'
    default:
      return message
  }
}
