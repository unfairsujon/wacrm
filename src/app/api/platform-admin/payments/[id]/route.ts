// ============================================================
// POST /api/platform-admin/payments/[id]
//
// Body: { action: "approve" | "reject", note?: string }
//
// Approve: extends the submission's account.subscription_active_
// until by the plan's day count — from the LATER of "now" or the
// account's current active-until, so a renewal made before expiry
// stacks onto the remaining time instead of discarding it.
// Reject: just marks the row 'rejected' with an optional note;
// the account's access is unaffected (it was never granted).
//
// Platform-owner only, service-role client (see
// GET /api/platform-admin/payments for why).
// ============================================================

import { NextResponse } from "next/server";

import {
  NotPlatformAdminError,
  requirePlatformRole,
  writePlatformAudit,
} from "@/lib/auth/platform-admin";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { getPlan, isBillingPlanId } from "@/lib/billing/plans";

const MAX_NOTE_LEN = 500;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requirePlatformRole("finance");
    const { id } = await params;

    const body = (await request.json().catch(() => null)) as
      | { action?: unknown; note?: unknown }
      | null;

    const action = body?.action;
    if (action !== "approve" && action !== "reject") {
      return NextResponse.json(
        { error: "'action' must be 'approve' or 'reject'" },
        { status: 400 },
      );
    }
    const note =
      typeof body?.note === "string" ? body.note.trim().slice(0, MAX_NOTE_LEN) : null;

    const admin = supabaseAdmin();

    const { data: submission, error: fetchErr } = await admin
      .from("payment_submissions")
      .select("id, account_id, plan, plan_id, status")
      .eq("id", id)
      .single();

    if (fetchErr || !submission) {
      return NextResponse.json({ error: "Payment not found" }, { status: 404 });
    }
    if (submission.status !== "pending") {
      return NextResponse.json(
        { error: `Already ${submission.status} — nothing to do` },
        { status: 409 },
      );
    }
    if (!isBillingPlanId(submission.plan)) {
      return NextResponse.json(
        { error: "Submission has an invalid plan; cannot process" },
        { status: 500 },
      );
    }

    const newStatus = action === "approve" ? "approved" : "rejected";

    const { error: updateErr } = await admin
      .from("payment_submissions")
      .update({
        status: newStatus,
        admin_note: note,
        reviewed_at: new Date().toISOString(),
        reviewed_by_user_id: actor.userId,
      })
      .eq("id", id)
      .eq("status", "pending"); // guard against a double-click race

    if (updateErr) {
      console.error(
        "[POST /api/platform-admin/payments/[id]] update error:",
        updateErr,
      );
      return NextResponse.json(
        { error: "Failed to update payment" },
        { status: 500 },
      );
    }

    if (action === "approve") {
      let planDays = 30;
      let selectedPlanName: string | null = null;
      let selectedMessageLimit = 5000;
      let selectedPlanId: string | null = submission.plan_id;
      if (submission.plan_id) {
        const { data: selectedPlan, error: planError } = await admin
          .from("subscription_plans")
          .select("id,days,message_limit,name")
          .eq("id", submission.plan_id)
          .maybeSingle();
        if (planError || !selectedPlan) {
          return NextResponse.json({ error: "Payment package no longer exists" }, { status: 500 });
        }
        planDays = selectedPlan.days;
        selectedPlanName = selectedPlan.name;
        selectedMessageLimit = selectedPlan.message_limit;
        selectedPlanId = selectedPlan.id;
      } else if (isBillingPlanId(submission.plan)) {
        planDays = getPlan(submission.plan).days;
        selectedPlanName = getPlan(submission.plan).label;
        selectedMessageLimit = submission.plan === "30day" ? 5000 : 50000;
      }

      const { data: account, error: accountErr } = await admin
        .from("accounts")
        .select("subscription_active_until")
        .eq("id", submission.account_id)
        .single();

      if (accountErr || !account) {
        console.error(
          "[POST /api/platform-admin/payments/[id]] account fetch error:",
          accountErr,
        );
        return NextResponse.json(
          { error: "Payment approved but failed to extend account — check manually" },
          { status: 500 },
        );
      }

      const now = new Date();
      const currentActiveUntil = account.subscription_active_until
        ? new Date(account.subscription_active_until)
        : null;
      const base = currentActiveUntil && currentActiveUntil > now ? currentActiveUntil : now;
      const newActiveUntil = new Date(base.getTime() + planDays * 24 * 60 * 60 * 1000);

      const { error: extendErr } = await admin
        .from("accounts")
        .update({
          subscription_active_until: newActiveUntil.toISOString(),
          current_plan_name: selectedPlanName,
          current_plan_id: selectedPlanId,
          feature_overrides: {},
          plan_assigned_at: new Date().toISOString(),
          plan_assigned_by: actor.userId,
          message_quota_limit: selectedMessageLimit,
          messages_used_this_period: 0,
          is_paused: false,
          is_banned: false,
        })
        .eq("id", submission.account_id);

      if (extendErr) {
        console.error(
          "[POST /api/platform-admin/payments/[id]] extend error:",
          extendErr,
        );
        return NextResponse.json(
          { error: "Payment approved but failed to extend account — check manually" },
          { status: 500 },
        );
      }

      await writePlatformAudit({
        actor,
        action: "payment_approved",
        targetType: "payment_submission",
        targetId: id,
        metadata: { accountId: submission.account_id, note },
      });

      return NextResponse.json({
        status: "approved",
        subscriptionActiveUntil: newActiveUntil.toISOString(),
      });
    }

    await writePlatformAudit({
      actor,
      action: "payment_rejected",
      targetType: "payment_submission",
      targetId: id,
      metadata: { accountId: submission.account_id, note },
    });
    return NextResponse.json({ status: "rejected" });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/platform-admin/payments/[id]] unexpected error:", err);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}
