// ============================================================
// GET /api/admin/plans
// POST /api/admin/plans (create/update plan)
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
      .from("subscription_plans")
      .select("*")
      .order("price_bdt", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ plans: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/admin/plans] unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json();
    const { id, name, price_bdt, message_limit, days, is_active } = body;

    const admin = supabaseAdmin();

    if (id) {
      // Update
      const { data, error } = await admin
        .from("subscription_plans")
        .update({ name, price_bdt, message_limit, days, is_active })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "subscription_plan_updated",
        targetType: "subscription_plan",
        targetId: id,
        metadata: { name, price_bdt, message_limit, days, is_active },
      });
      return NextResponse.json({ plan: data });
    } else {
      // Insert
      const { data, error } = await admin
        .from("subscription_plans")
        .insert({ name, price_bdt, message_limit, days, is_active: is_active ?? true })
        .select()
        .single();

      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "subscription_plan_created",
        targetType: "subscription_plan",
        targetId: data.id,
        metadata: { name, price_bdt, message_limit, days, is_active },
      });
      return NextResponse.json({ plan: data }, { status: 201 });
    }
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/plans] unexpected error:", err);
    const message = err instanceof Error ? err.message : "Failed to save plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
