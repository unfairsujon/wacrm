// ============================================================
// GET /api/billing/status
//
// Current caller's trial/subscription status, plus their most
// recent payment submission (so the /billing page can show
// "pending review" or "rejected — try again" instead of just a
// blank payment form). Any member may read this.
// ============================================================

import { NextResponse } from "next/server";

import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { computeBillingStatus } from "@/lib/billing/status";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    const { data: account, error: accountErr } = await ctx.supabase
      .from("accounts")
      .select(
        "trial_ends_at, subscription_active_until, current_plan_name, message_quota_limit, messages_used_this_period",
      )
      .eq("id", ctx.accountId)
      .single();

    if (accountErr || !account) {
      console.error("[GET /api/billing/status] account fetch error:", accountErr);
      return NextResponse.json(
        { error: "Failed to load billing status" },
        { status: 500 },
      );
    }

    const { data: latestSubmission, error: subErr } = await ctx.supabase
      .from("payment_submissions")
      .select("id, plan, amount_bdt, method, status, created_at, admin_note")
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (subErr) {
      console.error("[GET /api/billing/status] submission fetch error:", subErr);
    }

    const hasPendingSubmission = latestSubmission?.status === "pending";

    const result = computeBillingStatus({
      account,
      hasPendingSubmission,
    });
    const messageLimit = Math.max(0, account.message_quota_limit ?? 5000);
    const messagesUsed = Math.max(0, account.messages_used_this_period ?? 0);

    const response = NextResponse.json({
      status: result.status,
      isLocked: result.isLocked,
      trialEndsAt: result.trialEndsAt.toISOString(),
      subscriptionActiveUntil: result.subscriptionActiveUntil?.toISOString() ?? null,
      validUntil: (
        result.subscriptionActiveUntil ?? result.trialEndsAt
      ).toISOString(),
      planName: account.current_plan_name,
      messageLimit,
      messagesUsed,
      messagesRemaining: Math.max(0, messageLimit - messagesUsed),
      latestSubmission: latestSubmission ?? null,
    });
    response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  } catch (err) {
    return toErrorResponse(err);
  }
}
