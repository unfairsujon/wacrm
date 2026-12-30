// ============================================================
// GET /api/admin/users
// POST /api/admin/users (ban, pause, delete, update quota)
// ============================================================

import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/flows/admin-client";
import { computeBillingStatus } from "@/lib/billing/status";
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
      .select("id, name, trial_ends_at, subscription_active_until, is_banned, is_paused, message_quota_limit, messages_used_this_period, current_plan_name, current_plan_id, feature_overrides, plan_assigned_at, created_at, archived_at")
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const accountIds = (data ?? []).map((account) => account.id);
    const [profilesResult, configsResult] = await Promise.all([
      admin
        .from("profiles")
        .select("account_id,email,full_name")
        .in("account_id", accountIds),
      admin
        .from("whatsapp_config")
        .select("account_id,display_phone_number,phone_number_id,status,created_at")
        .in("account_id", accountIds),
    ]);

    const profilesByAccount = new Map<string, { email?: string; name?: string }>();
    for (const profile of profilesResult.data ?? []) {
      if (!profilesByAccount.has(profile.account_id)) {
        profilesByAccount.set(profile.account_id, {
          email: profile.email ?? undefined,
          name: profile.full_name ?? undefined,
        });
      }
    }
    const configsByAccount = new Map<
      string,
      { phoneNumber?: string; status?: string; count: number }
    >();
    for (const config of configsResult.data ?? []) {
      const current = configsByAccount.get(config.account_id);
      if (current) {
        current.count += 1;
      } else {
        configsByAccount.set(config.account_id, {
          phoneNumber: config.display_phone_number || config.phone_number_id || undefined,
          status: config.status ?? undefined,
          count: 1,
        });
      }
    }

    const users = (data ?? []).map((account) => {
      const billing = computeBillingStatus({
        account,
        hasPendingSubmission: false,
      });
      const billingValidUntil =
        billing.status === "active"
          ? billing.subscriptionActiveUntil ?? billing.trialEndsAt
          : billing.status === "trial"
            ? billing.trialEndsAt
            : billing.subscriptionActiveUntil ?? billing.trialEndsAt;

      return {
        ...account,
        billing_status: billing.status,
        billing_valid_until: billingValidUntil.toISOString(),
        owner_email: profilesByAccount.get(account.id)?.email ?? null,
        owner_name: profilesByAccount.get(account.id)?.name ?? null,
        whatsapp_phone: configsByAccount.get(account.id)?.phoneNumber ?? null,
        whatsapp_number_count: configsByAccount.get(account.id)?.count ?? 0,
        whatsapp_status: configsByAccount.get(account.id)?.status ?? "disconnected",
      };
    });

    return NextResponse.json({ users });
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

    if (action === "update_subscription") {
      const updates: Record<string, unknown> = {};
      if (typeof body.expiryDate === "string" && body.expiryDate.trim()) {
        const parsed = new Date(body.expiryDate.trim());
        if (Number.isNaN(parsed.getTime())) {
          return NextResponse.json({ error: "Invalid expiry date" }, { status: 400 });
        }
        updates.subscription_active_until = parsed.toISOString();
      }
      if (typeof body.messageLimit === "number" && Number.isFinite(body.messageLimit) && body.messageLimit >= 0) {
        updates.message_quota_limit = Math.floor(body.messageLimit);
      }
      if (Object.keys(updates).length === 0) {
        return NextResponse.json({ error: "No subscription fields to update" }, { status: 400 });
      }

      const { error } = await admin
        .from("accounts")
        .update(updates)
        .eq("id", accountId);
      if (error) throw error;

      await writePlatformAudit({
        actor,
        action: "account_subscription_updated",
        targetType: "account",
        targetId: accountId,
        metadata: updates,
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

    if (action === "assign_plan") {
      const planId =
        typeof body.planId === "string" && body.planId.trim()
          ? body.planId.trim()
          : null;
      if (!planId) {
        return NextResponse.json({ error: "Plan is required" }, { status: 400 });
      }
      const override =
        body.featureOverrides && typeof body.featureOverrides === "object"
          ? body.featureOverrides
          : {};

      const { data: plan, error: planError } = await admin
        .from("subscription_plans")
        .select("id,name,message_limit,days,slug")
        .eq("id", planId)
        .maybeSingle();
      if (planError || !plan) {
        return NextResponse.json({ error: "Package not found" }, { status: 404 });
      }

      const now = new Date();
      const expires = new Date(now.getTime() + plan.days * 24 * 60 * 60 * 1000);
      const { error: updateError } = await admin
        .from("accounts")
        .update({
          current_plan_id: plan.id,
          current_plan_name: plan.name,
          message_quota_limit: plan.message_limit,
          messages_used_this_period: 0,
          subscription_active_until: expires.toISOString(),
          feature_overrides: override,
          plan_assigned_at: now.toISOString(),
          plan_assigned_by: actor.userId,
          is_paused: false,
          is_banned: false,
        })
        .eq("id", accountId);
      if (updateError) throw updateError;

      await writePlatformAudit({
        actor,
        action: "account_plan_manually_assigned",
        targetType: "account",
        targetId: accountId,
        metadata: {
          planId: plan.id,
          planName: plan.name,
          messageLimit: plan.message_limit,
          days: plan.days,
          featureOverrides: override,
        },
      });
      return NextResponse.json({
        success: true,
        subscriptionActiveUntil: expires.toISOString(),
      });
    }

    if (action === "delete_account") {
      if (actor.role !== "owner") {
        return NextResponse.json({ error: "Only the owner can permanently delete a customer account" }, { status: 403 });
      }
      const confirmed = body.confirmed === true;
      if (!confirmed) {
        return NextResponse.json({ error: "Permanent deletion requires explicit confirmation" }, { status: 400 });
      }
      const { data: profiles } = await admin
        .from("profiles")
        .select("user_id")
        .eq("account_id", accountId);
      const userIds = (profiles ?? []).map((profile) => profile.user_id).filter(Boolean);

      await admin.from("profiles").delete().eq("account_id", accountId);
      const { error } = await admin
        .from("accounts")
        .delete()
        .eq("id", accountId);

      if (error) throw error;
      for (const userId of userIds) {
        const { error: deleteAuthError } = await admin.auth.admin.deleteUser(userId);
        if (deleteAuthError) {
          console.error("[DELETE account] auth user delete error:", deleteAuthError);
        }
      }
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
