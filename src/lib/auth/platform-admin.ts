import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";

export type PlatformRole = "owner" | "admin" | "support" | "finance" | "viewer";

const ROLE_LEVEL: Record<PlatformRole, number> = {
  viewer: 1,
  finance: 2,
  support: 2,
  admin: 3,
  owner: 4,
};

export class NotPlatformAdminError extends Error {
  readonly status = 403 as const;
  constructor(message = "Not authorized") {
    super(message);
    this.name = "NotPlatformAdminError";
  }
}

export async function requirePlatformRole(
  minimum: PlatformRole,
): Promise<{ userId: string; email: string; role: PlatformRole }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) throw new NotPlatformAdminError("Authentication required");

  const ownerEmail = process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
  if (ownerEmail && user.email.toLowerCase() === ownerEmail) {
    return { userId: user.id, email: user.email, role: "owner" };
  }

  const admin = supabaseAdmin();
  const { data, error } = await admin
    .from("platform_admin_members")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data?.role) throw new NotPlatformAdminError();
  const role = data.role as PlatformRole;
  if (ROLE_LEVEL[role] < ROLE_LEVEL[minimum]) {
    throw new NotPlatformAdminError();
  }
  return { userId: user.id, email: user.email, role };
}

export async function writePlatformAudit(input: {
  actor: { userId: string; email: string; role: PlatformRole };
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}) {
  await supabaseAdmin().from("platform_admin_audit").insert({
    actor_user_id: input.actor.userId,
    actor_email: input.actor.email,
    actor_role: input.actor.role,
    action: input.action,
    target_type: input.targetType ?? null,
    target_id: input.targetId ?? null,
    metadata: input.metadata ?? {},
    ip_address: input.ipAddress ?? null,
  });
}
