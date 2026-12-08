// ============================================================
// GET /api/admin/users
// POST /api/admin/users (ban, pause, delete, update quota)
// ============================================================

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformOwnerError,
  requirePlatformOwner,
} from "@/lib/auth/platform-owner";

export async function GET() {
  try {
    await requirePlatformOwner();

    const admin = supabaseAdmin();
    const { data, error } = await admin
      .from("accounts")
      .select("id, name, trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period, current_plan_name, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ users: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformOwnerError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/admin/users] unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requirePlatformOwner();
    const body = await request.json();
    const { accountId, action, is_banned, is_paused, message_quota_limit } = body;

    const admin = supabaseAdmin();

    if (action === "update_status") {
      const { error } = await admin
        .from("accounts")
        .update({ is_banned, is_paused, message_quota_limit })
        .eq("id", accountId);

      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    if (action === "delete_account") {
      const { error } = await admin
        .from("accounts")
        .delete()
        .eq("id", accountId);

      if (error) throw error;
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    if (err instanceof NotPlatformOwnerError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/users] unexpected error:", err);
    return NextResponse.json({ error: "Action failed" }, { status: 500 });
  }
}
