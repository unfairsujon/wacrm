import type { ChatMessage } from './types';

/** Longest the quoted customer message runs before we ellipsize it —
 *  keeps the internal note to a glanceable one-liner. */
const MAX_QUOTE_LEN = 160;

/**
 * Build the short internal note the auto-reply bot leaves on a
 * conversation when it hands off to a human. Deterministic — composed
 * from context we already have (no extra LLM call / token spend), so it
 * can't fail or add latency to the handoff.
 *
 * Reads as, e.g.:
 *   "🤖 AI agent handed off to a human. Last customer message:
 *    “can I speak to a manager about my refund?”"
 *
 */
export function buildHandoffSummary(args: { messages: ChatMessage[] }): string {
  const { messages } = args;

  const lastCustomer = [...messages]
    .reverse()
    .find((m) => m.role === 'user' && m.content.trim());

  const base = '🤖 AI agent handed off to a human.';

  if (!lastCustomer) return base;

  const quote = truncate(lastCustomer.content.trim(), MAX_QUOTE_LEN);
  return `${base} Last customer message: “${quote}”`;
}

export function buildHandoffAcknowledgement(
  messages: ChatMessage[],
  forceBengali = false
): string {
  const lastCustomer = [...messages]
    .reverse()
    .find((message) => message.role === 'user' && message.content.trim());
  const content = lastCustomer?.content ?? '';

  if (forceBengali || /[\u0980-\u09FF]/.test(content)) {
    return 'ধন্যবাদ—সঠিক তথ্য দিতে বিষয়টি আমাদের টিমের কাছে পাঠাচ্ছি।';
  }
  if (/[\uAC00-\uD7AF]/.test(content)) {
    return '문의해 주셔서 감사합니다. 정확한 안내를 위해 담당자에게 전달하겠습니다.';
  }
  return 'Thanks for your message. I’m passing this to our team so they can help with accurate information.';
}

function truncate(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, ' ');
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, max - 1).trimEnd()}…`;
}
