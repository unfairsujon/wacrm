"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import { ContactAvatar } from "@/components/inbox/contact-avatar";
import {
  getContactDisplayName,
  getContactPhoneLabel,
} from "@/lib/inbox/conversations";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  Plus,
  Camera,
  Loader2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

interface ContactSidebarProps {
  contact: Contact | null;
  onAvatarChange: (contactId: string, avatarUrl: string | null) => void;
}

const MAX_CONTACT_AVATAR_BYTES = 2 * 1024 * 1024;
const CONTACT_AVATAR_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export function ContactSidebar({
  contact,
  onAvatarChange,
}: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const tThread = useTranslations("Inbox.messageThread");

  const { accountId, canSendMessages } = useAuth();
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, and tags in parallel
    const [dealsRes, notesRes, tagsRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  const handleCopyPhone = useCallback(async () => {
    if (!contact?.phone) return;
    await navigator.clipboard.writeText(contact.phone);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAvatarUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !contact) return;

    if (!CONTACT_AVATAR_EXTENSIONS[file.type]) {
      toast.error(tSidebar("photoUnsupported"));
      return;
    }
    if (file.size > MAX_CONTACT_AVATAR_BYTES) {
      toast.error(tSidebar("photoTooLarge"));
      return;
    }
    if (!accountId) {
      toast.error(tSidebar("photoUploadFailed"));
      return;
    }

    setSavingAvatar(true);
    const supabase = createClient();
    let uploadedPath: string | null = null;
    try {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();
      if (userError || !user) {
        throw userError ?? new Error("Not authenticated");
      }

      const path = `${accountId}/${contact.id}/${crypto.randomUUID()}.${CONTACT_AVATAR_EXTENSIONS[file.type]}`;
      const { error: uploadError } = await supabase.storage
        .from("contact-avatars")
        .upload(path, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type,
        });
      if (uploadError) throw uploadError;
      uploadedPath = path;

      const { error: updateError } = await supabase
        .from("contacts")
        .update({ avatar_url: path })
        .eq("id", contact.id)
        .eq("account_id", accountId);
      if (updateError) {
        const { error: cleanupError } = await supabase.storage
          .from("contact-avatars")
          .remove([path]);
        if (cleanupError) {
          console.error(
            "[inbox] failed to clean up unlinked contact photo:",
            cleanupError,
          );
        }
        throw updateError;
      }

      if (isStoredContactAvatar(contact.avatar_url, accountId, contact.id)) {
        const { error: removeError } = await supabase.storage
          .from("contact-avatars")
          .remove([contact.avatar_url!]);
        if (removeError) {
          console.error(
            "[inbox] failed to remove replaced contact photo:",
            removeError,
          );
        }
      }

      onAvatarChange(contact.id, path);
      toast.success(tSidebar("photoUpdated"));
    } catch (error) {
      console.error("[inbox] contact photo upload failed:", {
        path: uploadedPath,
        error,
      });
      toast.error(tSidebar("photoUploadFailed"));
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (!contact?.avatar_url || !accountId) return;

    setSavingAvatar(true);
    const supabase = createClient();
    try {
      const { error: updateError } = await supabase
        .from("contacts")
        .update({ avatar_url: null })
        .eq("id", contact.id)
        .eq("account_id", accountId);
      if (updateError) throw updateError;

      if (isStoredContactAvatar(contact.avatar_url, accountId, contact.id)) {
        const { error: removeError } = await supabase.storage
          .from("contact-avatars")
          .remove([contact.avatar_url]);
        if (removeError) {
          console.error(
            "[inbox] failed to remove contact photo file:",
            removeError,
          );
        }
      }

      onAvatarChange(contact.id, null);
      toast.success(tSidebar("photoRemoved"));
    } catch (error) {
      console.error("[inbox] contact photo removal failed:", error);
      toast.error(tSidebar("photoRemoveFailed"));
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
    }
    setAddingNote(false);
  }, [contact, newNote, accountId]);

  if (!contact) {
    return (
      <div className="border-border bg-card flex h-full w-70 items-center justify-center border-l">
        <p className="text-muted-foreground text-sm">
          {tThread("selectConversation")}
        </p>
      </div>
    );
  }

  const displayName = getContactDisplayName(contact, "—");
  const phoneLabel = getContactPhoneLabel(contact, "—");

  return (
    <div className="border-border bg-card flex h-full w-70 flex-col border-l">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <ContactAvatar
              contact={contact}
              fallback="—"
              className="h-16 w-16 text-lg font-semibold"
            />
            {canSendMessages && (
              <>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleAvatarUpload}
                  aria-label={tSidebar("uploadPhoto")}
                />
                <div className="mt-3 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingAvatar}
                    onClick={() => avatarInputRef.current?.click()}
                  >
                    {savingAvatar ? (
                      <Loader2 className="mr-1 size-3 animate-spin" />
                    ) : (
                      <Camera className="mr-1 size-3" />
                    )}
                    {contact.avatar_url
                      ? tSidebar("changePhoto")
                      : tSidebar("uploadPhoto")}
                  </Button>
                  {contact.avatar_url && (
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label={tSidebar("removePhoto")}
                      title={tSidebar("removePhoto")}
                      disabled={savingAvatar}
                      onClick={handleAvatarRemove}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground mt-2 max-w-52 text-center text-[10px]">
                  {tSidebar("photoConsentHint")}
                </p>
              </>
            )}
            <h3 className="text-foreground mt-3 text-sm font-semibold">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-muted-foreground text-xs">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              className="text-muted-foreground hover:bg-muted flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors"
            >
              <Phone className="text-muted-foreground h-4 w-4" />
              <span className="flex-1 text-left">{phoneLabel}</span>
              {copied ? (
                <Check className="text-primary h-3 w-3" />
              ) : (
                <Copy className="text-muted-foreground h-3 w-3" />
              )}
            </button>

            {contact.email && (
              <div className="text-muted-foreground flex items-center gap-2 rounded-lg px-3 py-2 text-sm">
                <Mail className="text-muted-foreground h-4 w-4" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="border-border my-4 border-t" />

          {/* Tags */}
          <div>
            <div className="text-muted-foreground flex items-center gap-2 px-1 text-xs font-medium tracking-wider uppercase">
              <TagIcon className="h-3 w-3" />
              {tSidebar("tags")}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="text-muted-foreground px-1 text-xs">
                  {tSidebar("noTags")}
                </p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    {tag.name}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="border-border my-4 border-t" />

          {/* Active Deals */}
          <div>
            <div className="text-muted-foreground flex items-center gap-2 px-1 text-xs font-medium tracking-wider uppercase">
              <DollarSign className="h-3 w-3" />
              {tSidebar("deals")}
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="text-muted-foreground px-1 text-xs">
                  {tSidebar("noDeals")}
                </p>
              ) : (
                deals.map((deal) => (
                  <div key={deal.id} className="bg-muted rounded-lg px-3 py-2">
                    <p className="text-foreground text-sm font-medium">
                      {deal.title}
                    </p>
                    <div className="text-muted-foreground mt-1 flex items-center justify-between text-xs">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="border-border my-4 border-t" />

          {/* Notes */}
          <div>
            <div className="text-muted-foreground flex items-center gap-2 px-1 text-xs font-medium tracking-wider uppercase">
              <StickyNote className="h-3 w-3" />
              {tSidebar("notes")}
            </div>
            <div className="mt-2">
              <div className="flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={tSidebar("addNotePlaceholder")}
                  rows={2}
                  className="border-border bg-muted text-foreground placeholder-muted-foreground focus:border-primary/50 flex-1 resize-none rounded-lg border px-3 py-2 text-xs outline-none"
                />
                <Button
                  size="sm"
                  className="bg-primary hover:bg-primary/90 h-auto px-2"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div key={note.id} className="bg-muted rounded-lg px-3 py-2">
                    <p className="text-muted-foreground text-xs whitespace-pre-wrap">
                      {note.note_text}
                    </p>
                    <p className="text-muted-foreground mt-1 text-[10px]">
                      {format(new Date(note.created_at), "MMM d, yyyy HH:mm")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </ScrollArea>
    </div>
  );
}

function isStoredContactAvatar(
  path: string | undefined,
  accountId: string,
  contactId: string,
): path is string {
  return Boolean(path?.startsWith(`${accountId}/${contactId}/`));
}
