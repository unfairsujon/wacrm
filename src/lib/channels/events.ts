import type {
  ChannelPlatform,
  ConversationThreadType,
  ContentType,
} from '@/types';

export interface ChannelInboundEvent {
  platform: ChannelPlatform;
  externalAccountId?: string;
  externalPeerId: string;
  externalMessageId: string;
  text: string;
  contentType: ContentType;
  mediaUrl?: string;
  occurredAt: string;
  displayName: string;
  username?: string;
  threadType: ConversationThreadType;
  externalThreadId?: string;
  context: Record<string, unknown>;
}

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object'
    ? (value as UnknownRecord)
    : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function identifier(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value);
  }
  return stringValue(value);
}

function unixDate(value: unknown, milliseconds = false): string {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return new Date().toISOString();
  return new Date(milliseconds ? number : number * 1000).toISOString();
}

function metaAttachment(
  attachments: unknown
): { contentType: ContentType; mediaUrl?: string } | null {
  if (!Array.isArray(attachments)) return null;
  for (const candidate of attachments) {
    const attachment = record(candidate);
    const payload = record(attachment?.payload);
    const type = stringValue(attachment?.type);
    if (!type) continue;
    const contentType: ContentType =
      type === 'image' || type === 'video' || type === 'audio'
        ? type
        : type === 'file'
          ? 'document'
          : 'text';
    return {
      contentType,
      mediaUrl: stringValue(payload?.url),
    };
  }
  return null;
}

/**
 * Convert supported Meta Page/Instagram webhook changes into channel-neutral
 * events. Echoes, status updates, and non-comment feed changes are ignored.
 */
export function parseMetaChannelEvents(body: unknown): ChannelInboundEvent[] {
  const root = record(body);
  const platform: ChannelPlatform | null =
    root?.object === 'page'
      ? 'facebook'
      : root?.object === 'instagram'
        ? 'instagram'
        : null;
  if (!platform || !Array.isArray(root?.entry)) return [];

  const events: ChannelInboundEvent[] = [];
  for (const entryValue of root.entry) {
    const entry = record(entryValue);
    if (!entry) continue;

    if (Array.isArray(entry.messaging)) {
      for (const rawEvent of entry.messaging) {
        const event = record(rawEvent);
        const sender = record(event?.sender);
        const message = record(event?.message);
        const peerId = identifier(sender?.id);
        const messageId = identifier(message?.mid);
        if (!peerId || !messageId || message?.is_echo === true) continue;

        const attachment = metaAttachment(message?.attachments);
        const text =
          stringValue(record(message?.text)?.body) ??
          stringValue(message?.text) ??
          (attachment ? `[${attachment.contentType} attachment]` : '');
        if (!text) continue;

        events.push({
          platform,
          externalAccountId: identifier(entry.id),
          externalPeerId: peerId,
          externalMessageId: messageId,
          text,
          contentType: attachment?.contentType ?? 'text',
          mediaUrl: attachment?.mediaUrl,
          occurredAt: unixDate(event?.timestamp, true),
          displayName: `${platform === 'facebook' ? 'Facebook' : 'Instagram'} customer`,
          threadType: 'message',
          context: {},
        });
      }
    }

    if (!Array.isArray(entry.changes)) continue;
    for (const rawChange of entry.changes) {
      const change = record(rawChange);
      const value = record(change?.value);
      if (!value) continue;
      const field = stringValue(change?.field);
      const isComment =
        (platform === 'facebook' &&
          field === 'feed' &&
          value.item === 'comment') ||
        (platform === 'instagram' && field === 'comments');
      if (!isComment || value.verb === 'remove' || value.verb === 'hide')
        continue;

      const from = record(value.from);
      const peerId = identifier(from?.id);
      const commentId = identifier(value.comment_id) ?? identifier(value.id);
      const text = stringValue(value.message) ?? stringValue(value.text);
      if (!peerId || !commentId || !text || peerId === String(entry.id ?? '')) {
        continue;
      }

      events.push({
        platform,
        externalAccountId: identifier(entry.id),
        externalPeerId: peerId,
        externalMessageId: commentId,
        text,
        contentType: 'text',
        occurredAt: unixDate(value.created_time ?? value.timestamp),
        displayName:
          stringValue(from?.name) ??
          stringValue(from?.username) ??
          `${platform === 'facebook' ? 'Facebook' : 'Instagram'} customer`,
        username: stringValue(from?.username),
        threadType: 'comment',
        externalThreadId: commentId,
        context: {
          postId: identifier(value.post_id),
          mediaId: identifier(record(value.media)?.id),
          commentId,
          parentId: identifier(value.parent_id),
        },
      });
    }
  }
  return events;
}

/** Convert a Telegram Bot API `message` update into an inbox event. */
export function parseTelegramMessage(
  update: unknown
): ChannelInboundEvent | null {
  const root = record(update);
  const message = record(root?.message);
  const sender = record(message?.from);
  const chat = record(message?.chat);
  const externalPeerId = identifier(chat?.id);
  const externalUserId = identifier(sender?.id);
  const externalMessageId = identifier(message?.message_id);
  if (!message || !sender || sender.is_bot === true) return null;
  if (!externalPeerId || !externalUserId || !externalMessageId) return null;

  const photo = Array.isArray(message.photo) && message.photo.length > 0;
  const contentType: ContentType = photo
    ? 'image'
    : message.video
      ? 'video'
      : message.voice || message.audio
        ? 'audio'
        : message.document
          ? 'document'
          : 'text';
  const text =
    stringValue(message.text) ??
    stringValue(message.caption) ??
    (contentType === 'text' ? '' : `[${contentType} attachment]`);
  if (!text) return null;

  const displayName = [
    stringValue(sender.first_name),
    stringValue(sender.last_name),
  ]
    .filter(Boolean)
    .join(' ');

  return {
    platform: 'telegram',
    externalPeerId,
    externalMessageId,
    text,
    contentType,
    occurredAt: unixDate(message.date),
    displayName:
      displayName || stringValue(sender.username) || 'Telegram customer',
    username: stringValue(sender.username),
    threadType: 'message',
    context: { chatType: stringValue(chat?.type) },
  };
}
