import { supabaseAdmin } from './admin-client';
import { getPlatformGeminiApiKey, loadAiConfig } from './config';
import { buildConversationContext } from './context';
import { retrieveKnowledge } from './knowledge';
import { generateReply } from './generate';
import { AI_PROVIDER_DEFAULT_MODEL, buildSystemPrompt } from './defaults';
import { buildHandoffAcknowledgement, buildHandoffSummary } from './handoff';
import { requiresBengaliReply } from './business-profile';
import { transcribeGeminiAudio } from './providers/gemini';
import { logAiUsage } from './usage';
import { latestUserMessage } from './query';
import { engineSendText } from '@/lib/flows/meta-send';
import { sendChannelAiReply } from '@/lib/channels/server';
import { getWhatsAppConfigForAccount } from '@/lib/whatsapp/account-config';
import { decrypt } from '@/lib/whatsapp/encryption';
import { downloadMedia, getMediaUrl } from '@/lib/whatsapp/meta-api';

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string;
  conversationId: string;
  contactId: string;
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string;
  inboundMessageId?: string;
  allowHumanTakeover?: boolean;
}

export type AiReplyOutcome = 'sent' | 'handed_off' | 'skipped' | 'failed';

/**
 * AI auto-reply for an inbound message that has passed the human-response
 * wait period.
 *
 * Invoked by the delayed reply queue only when no deterministic flow
 * consumed the message (flows win). It owns its try/catch and NEVER
 * throws — failures must not affect the webhook's 200 to Meta.
 *
 * Eligibility gates (any → no reply):
 *   - AI off / auto-reply disabled for the account
 *   - a human or bot has already replied to the queued inbound
 *   - a newer customer message has superseded the queued inbound
 *   - a human responder automation is active
 *   - there's nothing to reply to
 *
 * Meta direct-message replies are limited to the 24h messaging window.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs
): Promise<AiReplyOutcome> {
  const { accountId, conversationId, contactId, configOwnerUserId } = args;

  try {
    const db = supabaseAdmin();

    const [config, autoRespondersResult, conversationResult] =
      await Promise.all([
        loadAiConfig(db, accountId),
        db
          .from('automations')
          .select('id')
          .eq('account_id', accountId)
          .eq('is_active', true)
          .in('trigger_type', ['new_message_received', 'keyword_match'])
          .limit(1),
        db
          .from('conversations')
          .select(
            'assigned_agent_id, ai_autoreply_disabled, channel, thread_type'
          )
          .eq('id', conversationId)
          .eq('account_id', accountId)
          .maybeSingle(),
      ]);
    if (!config || !config.autoReplyEnabled) return 'skipped';

    const { data: conv, error: convErr } = conversationResult;
    if (convErr) throw convErr;
    if (!conv) return 'skipped';
    const channel = conv.channel ?? 'whatsapp';
    if (
      !['whatsapp', 'facebook', 'instagram', 'telegram'].includes(channel) ||
      (channel !== 'whatsapp' && conv.thread_type !== 'message')
    ) {
      return 'skipped';
    }

    // Deterministic responders run before the AI queue for every channel.
    // They win over the LLM so one inbound message never gets two replies.
    if (autoRespondersResult.error) throw autoRespondersResult.error;
    if (autoRespondersResult.data?.length) return 'skipped';

    if (conv.ai_autoreply_disabled) return 'skipped';
    if (!args.allowHumanTakeover && conv.assigned_agent_id) return 'skipped';
    if (
      args.inboundMessageId &&
      !(await isStillUnansweredLatestInbound(
        db,
        conversationId,
        args.inboundMessageId,
        channel
      ))
    ) {
      return 'skipped';
    }

    await transcribeInboundAudioMessages(db, {
      accountId,
      conversationId,
      config,
    });

    const messages = await buildConversationContext(db, conversationId);
    if (messages.length === 0) return 'skipped';

    // Ground the reply in the account's knowledge base (best-effort).
    const knowledge = await retrieveKnowledge(
      db,
      accountId,
      config,
      latestUserMessage(messages)
    );

    const hasVoiceInput = messages[messages.length - 1]?.content.startsWith(
      '[Voice message]:'
    );
    const basePrompt = buildSystemPrompt({
      userPrompt: config.systemPrompt,
      mode: 'auto_reply',
      knowledge,
    });
    const systemPrompt = hasVoiceInput
      ? `${basePrompt}\n\nThe customer sent a voice/audio message (transcribed above). Listen to what they asked and reply clearly and helpfully in Bengali (বাংলা).`
      : basePrompt;

    let generated: Awaited<ReturnType<typeof generateReply>> | null = null;
    try {
      generated = await generateReply({
        config,
        systemPrompt,
        messages,
        maxOutputTokens: 256,
      });
    } catch (error) {
      console.error(
        '[ai auto-reply] generation failed; handing off to a human:',
        error
      );
    }

    // Record token spend for the account's configured provider.
    // Fire-and-forget so it never adds latency to the customer-facing send: `logAiUsage`
    // swallows its own errors, so the floating promise can't reject.
    // Logged regardless of handoff — the provider call happened either
    // way.
    if (generated) {
      void logAiUsage(db, {
        accountId,
        conversationId,
        mode: 'auto_reply',
        provider: config.provider,
        model: config.model,
        usage: generated.usage,
      });
    }

    const text = generated?.text ?? '';
    const handoff = generated?.handoff ?? true;
    let isUrgentSentiment = false;

    // --- সেন্টিমেন্ট অ্যানালাইসিস এবং অটো-ট্যাগিং শুরু ---
    if (text) {
      try {
        const sentiment = await generateReply({
          config,
          systemPrompt: "Analyze the sentiment of the following message. Return ONLY one word: 'positive', 'negative', 'neutral', or 'urgent'.",
          messages: [{ role: 'user', content: text }],
          maxOutputTokens: 10,
        });

        const sentimentResult = sentiment.text.toLowerCase().trim();
        const allowedSentiments = ['positive', 'negative', 'neutral', 'urgent'];

        if (allowedSentiments.includes(sentimentResult)) {
          if (sentimentResult === 'urgent') {
            isUrgentSentiment = true;
          }
          const tag = `sentiment:${sentimentResult}`;

          await db
            .from('conversations')
            .update({
              tags: db.rpc('array_append', { array_column: 'tags', element: tag }),
            })
            .eq('id', conversationId)
            .eq('account_id', accountId); // Security: IDOR protection
        }
      } catch (e) {
        console.error('[ai auto-reply] sentiment/tagging failed:', e);
      }
    }
    // --- সেন্টিমেন্ট অ্যানালাইসিস এবং অটো-ট্যাগিং শেষ ---

    if (args.inboundMessageId) {
      const currentConfig = await loadAiConfig(db, accountId);
      if (!currentConfig?.autoReplyEnabled) return 'skipped';
      const currentResponders = await db
        .from('automations')
        .select('id')
        .eq('account_id', accountId)
        .eq('is_active', true)
        .in('trigger_type', ['new_message_received', 'keyword_match'])
        .limit(1);
      if (currentResponders.error) throw currentResponders.error;
      if (currentResponders.data?.length) return 'skipped';
    }

    if (handoff || isUrgentSentiment || !text) {
      if (
        args.inboundMessageId &&
        !(await isStillUnansweredLatestInbound(
          db,
          conversationId,
          args.inboundMessageId,
          channel
        ))
      ) {
        return 'skipped';
      }

      // The model can't (or shouldn't) answer — stop auto-replying on
      // this thread and hand it to a human. We (a) pause the bot here,
      // (b) route the conversation to the
      // configured handoff agent — null leaves it in the shared queue —
      // and (c) leave a short internal note so whoever picks it up has
      // context. Assigning fires the `on_conversation_assigned` trigger,
      // which notifies the agent.
      const summary = buildHandoffSummary({
        messages,
      });
      const customerReply =
        text ||
        buildHandoffAcknowledgement(
          messages,
          requiresBengaliReply(config.systemPrompt)
        );
      const update: Record<string, unknown> = {
        ai_autoreply_disabled: true,
        ai_handoff_summary: summary,
      };
      // Only set the assignee when a target is configured AND the thread
      // isn't already owned — never stomp an existing human assignment.
      if (config.handoffAgentId && !conv.assigned_agent_id) {
        update.assigned_agent_id = config.handoffAgentId;
      }
      let handoffUpdate = db
        .from('conversations')
        .update(update)
        .eq('id', conversationId)
        .eq('account_id', accountId);
      if (typeof conv.ai_autoreply_disabled === 'boolean') {
        handoffUpdate = handoffUpdate.eq(
          'ai_autoreply_disabled',
          conv.ai_autoreply_disabled
        );
      }
      handoffUpdate = conv.assigned_agent_id
        ? handoffUpdate.eq('assigned_agent_id', conv.assigned_agent_id)
        : handoffUpdate.is('assigned_agent_id', null);
      const { data: handoffClaim, error: handoffError } =
        await handoffUpdate.select('id').maybeSingle();
      if (handoffError) throw handoffError;
      if (args.inboundMessageId && !handoffClaim) return 'skipped';

      if (channel === 'whatsapp') {
        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text: customerReply,
          aiGenerated: true,
        });
      } else {
        await sendChannelAiReply({
          accountId,
          conversationId,
          text: customerReply,
        });
      }
      return 'handed_off';
    }

    if (args.inboundMessageId) {
      if (
        !(await isStillUnansweredLatestInbound(
          db,
          conversationId,
          args.inboundMessageId,
          channel
        ))
      ) {
        return 'skipped';
      }

      let takeoverUpdate = db
        .from('conversations')
        .update({
          assigned_agent_id: null,
          ai_autoreply_disabled: false,
        })
        .eq('id', conversationId)
        .eq('account_id', accountId);
      takeoverUpdate = conv.assigned_agent_id
        ? takeoverUpdate.eq('assigned_agent_id', conv.assigned_agent_id)
        : takeoverUpdate.is('assigned_agent_id', null);
      takeoverUpdate = takeoverUpdate.eq(
        'ai_autoreply_disabled',
        conv.ai_autoreply_disabled
      );
      const { data: takeover, error: takeoverError } = await takeoverUpdate
        .select('id')
        .maybeSingle();
      if (takeoverError) throw takeoverError;
      if (!takeover) return 'skipped';
    }

    try {
      if (channel === 'whatsapp') {
        await engineSendText({
          accountId,
          userId: configOwnerUserId,
          conversationId,
          contactId,
          text,
          aiGenerated: true,
        });
      } else {
        await sendChannelAiReply({ accountId, conversationId, text });
      }
      return 'sent';
    } catch (sendError) {
      if (args.inboundMessageId) {
        const { error: restoreError } = await db
          .from('conversations')
          .update({
            assigned_agent_id: conv.assigned_agent_id,
            ai_autoreply_disabled: conv.ai_autoreply_disabled,
          })
          .eq('id', conversationId)
          .eq('account_id', accountId)
          .is('assigned_agent_id', null)
          .eq('ai_autoreply_disabled', false);
        if (restoreError) {
          console.error(
            '[ai auto-reply] failed to restore human ownership:',
            restoreError
          );
        }
      }
      throw sendError;
    }
  } catch (err) {
    console.error('[ai auto-reply] dispatch failed:', err);
    return 'failed';
  }
}

async function isStillUnansweredLatestInbound(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
  channel: string
): Promise<boolean> {
  const { data: inbound, error: inboundError } = await db
    .from('messages')
    .select('id, created_at, sender_type')
    .eq('id', inboundMessageId)
    .eq('conversation_id', conversationId)
    .maybeSingle();
  if (inboundError) throw inboundError;
  if (!inbound || inbound.sender_type !== 'customer') return false;
  const inboundTime = Date.parse(inbound.created_at);
  if (
    !Number.isFinite(inboundTime) ||
    (channel !== 'telegram' &&
      Date.now() - inboundTime >= 24 * 60 * 60 * 1000)
  ) {
    return false;
  }

  const { data: latestInbound, error: latestError } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestError) throw latestError;
  if (latestInbound?.id !== inboundMessageId) return false;

  const { data: reply, error: replyError } = await db
    .from('messages')
    .select('id')
    .eq('conversation_id', conversationId)
    .in('sender_type', ['agent', 'bot'])
    .gt('created_at', inbound.created_at)
    .limit(1)
    .maybeSingle();
  if (replyError) throw replyError;

  return !reply;
}

const WHATSAPP_MEDIA_PROXY_PREFIX = '/api/whatsapp/media/';
const MAX_INBOUND_AUDIO_BYTES = 8 * 1024 * 1024;

async function fetchInboundAudioBytes(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  conversationId: string,
  mediaUrl: string
): Promise<{ bytes: Uint8Array; mimeType: string | null } | null> {
  if (mediaUrl.startsWith(WHATSAPP_MEDIA_PROXY_PREFIX)) {
    const mediaId = mediaUrl.slice(WHATSAPP_MEDIA_PROXY_PREFIX.length).trim();
    if (!mediaId) return null;
    const { data: waConfig } = await getWhatsAppConfigForAccount(
      db,
      accountId,
      conversationId
    );
    if (!waConfig?.access_token) return null;
    const accessToken = decrypt(waConfig.access_token);
    const mediaInfo = await getMediaUrl({ mediaId, accessToken });
    const { buffer, contentType } = await downloadMedia({
      downloadUrl: mediaInfo.url,
      accessToken,
    });
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_INBOUND_AUDIO_BYTES) {
      return null;
    }
    return {
      bytes: new Uint8Array(buffer),
      mimeType: contentType || mediaInfo.mimeType || null,
    };
  }

  if (mediaUrl.startsWith('https://')) {
    const res = await fetch(mediaUrl, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_INBOUND_AUDIO_BYTES) {
      return null;
    }
    return {
      bytes: new Uint8Array(buffer),
      mimeType: res.headers.get('content-type'),
    };
  }

  return null;
}

async function transcribeInboundAudioMessages(
  db: ReturnType<typeof supabaseAdmin>,
  args: {
    accountId: string;
    conversationId: string;
    config: { provider: string; apiKey: string };
  }
): Promise<void> {
  const { data: audioRows, error } = await db
    .from('messages')
    .select('id, content_text, media_url, media_type')
    .eq('conversation_id', args.conversationId)
    .eq('sender_type', 'customer')
    .eq('content_type', 'audio')
    .order('created_at', { ascending: false })
    .limit(3);

  if (error || !audioRows?.length) return;

  const untranscribed = audioRows.filter(
    (row: { content_text: string | null; media_url: string | null }) =>
      !row.content_text?.trim() && Boolean(row.media_url)
  );
  if (untranscribed.length === 0) return;

  const geminiKey =
    args.config.provider === 'gemini'
      ? args.config.apiKey
      : getPlatformGeminiApiKey();
  if (!geminiKey) {
    console.warn(
      '[ai auto-reply] skipping inbound audio transcription: Gemini API key not configured'
    );
    return;
  }

  const model = AI_PROVIDER_DEFAULT_MODEL.gemini;
  for (const row of untranscribed) {
    try {
      const fetched = await fetchInboundAudioBytes(
        db,
        args.accountId,
        args.conversationId,
        row.media_url as string
      );
      if (!fetched) continue;

      const rawMime = row.media_type || fetched.mimeType || 'audio/ogg';
      const mimeType = rawMime.split(';', 1)[0].trim().toLowerCase() || 'audio/ogg';

      const result = await transcribeGeminiAudio({
        apiKey: geminiKey,
        model,
        mimeType,
        audio: fetched.bytes,
      });

      const transcriptText = result.text.trim();
      if (!transcriptText) continue;

      await db
        .from('messages')
        .update({ content_text: `[Voice message]: ${transcriptText}` })
        .eq('id', row.id)
        .eq('conversation_id', args.conversationId);

      void logAiUsage(db, {
        accountId: args.accountId,
        conversationId: args.conversationId,
        mode: 'transcription',
        provider: 'gemini',
        model,
        usage: result.usage,
      });
    } catch (err) {
      console.error('[ai auto-reply] inbound audio transcription failed:', err);
    }
  }
}
