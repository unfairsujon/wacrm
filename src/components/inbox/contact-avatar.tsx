"use client";

import { useEffect, useState } from "react";
import type { Contact } from "@/types";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

interface ContactAvatarProps {
  contact: Pick<Contact, "phone" | "avatar_url"> | null | undefined;
  fallback: string;
  className: string;
}

export function ContactAvatar({ contact, className }: ContactAvatarProps) {
  const avatarUrl = contact?.avatar_url || null;

  return (
    <Avatar className={cn("bg-muted text-foreground shrink-0", className)}>
      {avatarUrl &&
        (/^https?:\/\//i.test(avatarUrl) || avatarUrl.startsWith("data:") ? (
          <AvatarImage src={avatarUrl} alt="" />
        ) : (
          <StoredContactAvatar key={avatarUrl} path={avatarUrl} />
        ))}
      <AvatarFallback>
        <UserRound className="size-4" aria-hidden="true" />
      </AvatarFallback>
    </Avatar>
  );
}

function StoredContactAvatar({ path }: { path: string }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void createClient()
      .storage.from("contact-avatars")
      .createSignedUrl(path, 60 * 60)
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data?.signedUrl) {
          console.error("[inbox] failed to load contact photo:", error);
          return;
        }
        setSignedUrl(data.signedUrl);
      })
      .catch((error: unknown) => {
        if (active) {
          console.error("[inbox] failed to load contact photo:", error);
        }
      });

    return () => {
      active = false;
    };
  }, [path]);

  return signedUrl ? <AvatarImage src={signedUrl} alt="" /> : null;
}
