import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from './admin-client';
import { dispatchInboundToAiReply } from './auto-reply';
import { loadAiConfig } from './config';

export const AI_REPLY_WAIT_MS = 1_000;
const QUEUE_BATCH_SIZE = 50;

interface EnqueueArgs {
  accountId: string;
  conversationId: string;
  contactId: string;
  configOwnerUserId: string;
  inboundMessageId: string;
  inboundCreatedAt: string;
}

interface AiReplyJob {
  id: string;
  account_id: string;
  conversation_id: string;
  contact_id: string;
  config_owner_user_id: string;
  inbound_message_id: string;
}

export async function enqueueDelayedAiReply(
  args: EnqueueArgs
): Promise<boolean> {
  const db = supabaseAdmin();
  const config = await loadAiConfig(db, args.accountId);
  if (!config?.autoReplyEnabled) return false;

  const inboundTime = Date.parse(args.inboundCreatedAt);
  if (!Number.isFinite(inboundTime)) {
    throw new Error('Invalid inbound message timestamp for AI reply queue');
  }

  const { error } = await db.from('ai_reply_queue').upsert(
    {
      account_id: args.accountId,
      conversation_id: args.conversationId,
      contact_id: args.contactId,
      config_owner_user_id: args.configOwnerUserId,
      inbound_message_id: args.inboundMessageId,
      run_at: new Date(
        Math.min(inboundTime, Date.now()) + AI_REPLY_WAIT_MS
      ).toISOString(),
    },
    { onConflict: 'inbound_message_id', ignoreDuplicates: true }
  );

  if (error) throw error;
  return true;
}

export async function processDueAiRepliesAfterGrace(
  inboundCreatedAt: string
): Promise<{
  processed: number;
}> {
  const inboundTime = Date.parse(inboundCreatedAt);
  const runAt =
    Number.isFinite(inboundTime)
      ? Math.min(inboundTime, Date.now()) + AI_REPLY_WAIT_MS
      : Date.now();
  const remainingWait = Math.max(0, runAt - Date.now());
  if (remainingWait > 0) {
    await new Promise((resolve) => setTimeout(resolve, remainingWait));
  }
  return processDueAiReplies();
}

export async function processDueAiReplies(
  db: SupabaseClient = supabaseAdmin()
): Promise<{ processed: number }> {
  const { data: dueJobs, error: fetchError } = await db
    .from('ai_reply_queue')
    .select(
      'id, account_id, conversation_id, contact_id, config_owner_user_id, inbound_message_id'
    )
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(QUEUE_BATCH_SIZE);

  if (fetchError) throw fetchError;

  let processed = 0;
  for (const job of (dueJobs ?? []) as AiReplyJob[]) {
    const { data: claimed, error: claimError } = await db
      .from('ai_reply_queue')
      .update({ status: 'processing' })
      .eq('id', job.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (claimError) {
      console.error('[ai-reply-queue] claim failed:', claimError.message);
      continue;
    }
    if (!claimed) continue;

    let status: 'sent' | 'handed_off' | 'skipped' | 'failed';
    try {
      status = await dispatchInboundToAiReply({
        accountId: job.account_id,
        conversationId: job.conversation_id,
        contactId: job.contact_id,
        configOwnerUserId: job.config_owner_user_id,
        inboundMessageId: job.inbound_message_id,
        allowHumanTakeover: true,
      });
    } catch (error) {
      console.error('[ai-reply-queue] dispatch failed:', error);
      status = 'failed';
    }

    const { error: finishError } = await db
      .from('ai_reply_queue')
      .update({
        status,
        error_message: status === 'failed' ? 'AI reply dispatch failed' : null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('status', 'processing');

    if (finishError) {
      console.error(
        '[ai-reply-queue] completion update failed:',
        finishError.message
      );
      continue;
    }
    processed += 1;
  }

  return { processed };
}
