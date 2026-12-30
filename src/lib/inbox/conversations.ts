import type { Conversation, Contact, ConversationStatus, Tag } from "@/types";

/**
 * Conversation select that embeds the contact plus its tags, so the Inbox
 * can filter conversations by contact tag without a second round-trip.
 * `contact_tags(tags(*))` returns the join rows; {@link normalizeConversation}
 * flattens them onto `contact.tags`.
 */
export const CONVERSATION_SELECT =
  "*, contact:contacts(*, contact_tags(tags(*)))";

export type InboxFilter = ConversationStatus | "all" | "unread";

export type InboxFilterCounts = Record<InboxFilter, number>;

export function countInboxConversations(
  conversations: readonly Conversation[],
): InboxFilterCounts {
  const counts: InboxFilterCounts = {
    all: conversations.length,
    unread: 0,
    open: 0,
    pending: 0,
    closed: 0,
  };

  for (const conversation of conversations) {
    counts[conversation.status] += 1;
    if (conversation.unread_count > 0) counts.unread += 1;
  }

  return counts;
}

export function getContactPhoneLabel(
  contact: Pick<Contact, "phone"> | null | undefined,
  fallback: string,
): string {
  const phone = contact?.phone?.trim();
  if (!phone) return fallback;
  return /^\d{7,15}$/.test(phone) ? `+${phone}` : phone;
}

export function getContactDisplayName(
  contact: Pick<Contact, "name" | "phone"> | null | undefined,
  fallback: string,
): string {
  const name = contact?.name?.trim();
  return name || getContactPhoneLabel(contact, fallback);
}

/** Raw shape returned by {@link CONVERSATION_SELECT} before flattening. */
type RawContact = Contact & { contact_tags?: { tags: Tag | null }[] };
type RawConversation = Omit<Conversation, "contact"> & {
  contact?: RawContact | null;
};

/**
 * Flatten the embedded `contact_tags(tags(*))` join into `contact.tags`.
 * Safe to call on rows fetched with {@link CONVERSATION_SELECT}; a row with
 * no contact (e.g. a freshly-inserted conversation) passes through untouched.
 */
export function normalizeConversation(raw: RawConversation): Conversation {
  const rawContact = raw.contact;
  if (!rawContact) return raw as Conversation;

  const { contact_tags, ...contact } = rawContact;
  return {
    ...raw,
    contact: {
      ...contact,
      tags: (contact_tags ?? [])
        .map((ct) => ct.tags)
        .filter((t): t is Tag => t != null),
    },
  };
}

export function normalizeConversations(
  rows: RawConversation[],
): Conversation[] {
  return rows.map(normalizeConversation);
}

export interface ContactFilters {
  /** Tag ids; a conversation matches if its contact has ANY of them (OR). */
  tagIds: string[];
  /** Exact company match, or null for no company filter. */
  company: string | null;
}

/**
 * Whether a conversation passes the contact-based Inbox filters (issue #272).
 * Empty `tagIds` and null `company` are no-ops, so the default (no filters)
 * always matches. Tags use OR logic, consistent with Broadcast audiences.
 */
export function matchesContactFilters(
  conversation: Conversation,
  { tagIds, company }: ContactFilters,
): boolean {
  if (tagIds.length > 0) {
    const contactTagIds = conversation.contact?.tags ?? [];
    if (!contactTagIds.some((t) => tagIds.includes(t.id))) return false;
  }

  if (company !== null && conversation.contact?.company?.trim() !== company) {
    return false;
  }

  return true;
}
