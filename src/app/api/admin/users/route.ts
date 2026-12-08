// ============================================================
// GET /api/admin/users
// POST /api/admin/users (ban, pause, delete, update quota)
// ============================================================

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformAdminError,
  requirePlatformRole,
  writePlatformAudit,
} from "@/lib/auth/platform-admin";

export async function GET() {
  try {
    await requirePlatformRole("viewer");

    const admin = supabaseAdmin();
    const { data, error } = await admin
      .from("accounts")
      .select("id, name, trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period, current_plan_name, created_at, archived_at")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ users: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/admin/users] unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json();
    const { accountId, action, is_banned, is_paused, message_quota_limit } = body;

    const admin = supabaseAdmin();

    if (action === "update_status") {
      const { error } = await admin
        .from("accounts")
        .update({ is_banned, is_paused, message_quota_limit })
        .eq("id", accountId);

      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "account_status_updated",
        targetType: "account",
        targetId: accountId,
        metadata: { is_banned, is_paused, message_quota_limit },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "archive_account") {
      const reason = typeof body.reason === "string" ? body.reason.trim() : null;
      if (!reason) return NextResponse.json({ error: "Archive reason is required" }, { status: 400 });
      const { error } = await admin
        .from("accounts")
        .update({
          archived_at: new Date().toISOString(),
          archived_by_user_id: actor.userId,
          archive_reason: reason,
          is_paused: true,
        })
        .eq("id", accountId);
      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "account_archived",
        targetType: "account",
        targetId: accountId,
        metadata: { reason },
      });
      return NextResponse.json({ success: true });
    }

    if (action === "delete_account") {
      if (actor.role !== "owner") {
        return NextResponse.json({ error: "Only the owner can permanently delete a customer account" }, { status: 403 });
      }
      const confirmed = body.confirmed === true;
      if (!confirmed) {
        return NextResponse.json({ error: "Permanent deletion requires explicit confirmation" }, { status: 400 });
      }
      const { error } = await admin
        .from("accounts")
        .delete()
        .eq("id", accountId);

      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "account_permanently_deleted",
        targetType: "account",
        targetId: accountId,
      });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/users] unexpected error:", err);
    return NextResponse.json({ error: "Action failed" }, { status: 500 });
  }
}
