import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformAdminError,
  requirePlatformRole,
} from "@/lib/auth/platform-admin";

export async function GET() {
  try {
    await requirePlatformRole("viewer");
    const admin = supabaseAdmin();
    const [accounts, pending, plans, audit] = await Promise.all([
      admin
        .from("accounts")
        .select("id,is_banned,is_paused,archived_at,message_quota_limit,messages_used_this_period,trial_ends_at,subscription_active_until"),
      admin
        .from("payment_submissions")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending"),
      admin
        .from("subscription_plans")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),
      admin
        .from("platform_admin_audit")
        .select("id,action,actor_email,created_at")
        .order("created_at", { ascending: false })
        .limit(8),
    ]);

    if (accounts.error) throw accounts.error;
    const rows = accounts.data ?? [];
    const now = Date.now();
    const atSoftLimit = rows.filter(
      (row) => row.message_quota_limit > 0 &&
        row.messages_used_this_period / row.message_quota_limit >= 0.8,
    ).length;

    return NextResponse.json({
      overview: {
        totalAccounts: rows.length,
        activeAccounts: rows.filter((row) => !row.is_banned && !row.is_paused && !row.archived_at).length,
        pausedAccounts: rows.filter((row) => row.is_paused).length,
        bannedAccounts: rows.filter((row) => row.is_banned).length,
        archivedAccounts: rows.filter((row) => !!row.archived_at).length,
        pendingPayments: pending.count ?? 0,
        activePlans: plans.count ?? 0,
        atSoftUsageLimit: atSoftLimit,
        expiringTrials: rows.filter((row) => {
          const end = new Date(row.trial_ends_at).getTime();
          return end > now && end - now <= 7 * 24 * 60 * 60 * 1000;
        }).length,
      },
      recentAudit: audit.data ?? [],
    });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/admin/overview] unexpected error:", err);
    return NextResponse.json({ error: "Failed to load overview" }, { status: 500 });
  }
}
