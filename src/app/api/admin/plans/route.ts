// ============================================================
// GET /api/admin/plans
// POST /api/admin/plans (create/update plan)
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
      .from("subscription_plans")
      .select("*")
      .order("price_bdt", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ plans: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformOwnerError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[GET /api/admin/plans] unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await requirePlatformOwner();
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
      return NextResponse.json({ plan: data });
    } else {
      // Insert
      const { data, error } = await admin
        .from("subscription_plans")
        .insert({ name, price_bdt, message_limit, days, is_active: is_active ?? true })
        .select()
        .single();

      if (error) throw error;
      return NextResponse.json({ plan: data }, { status: 201 });
    }
  } catch (err) {
    if (err instanceof NotPlatformOwnerError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/plans] unexpected error:", err);
    const message = err instanceof Error ? err.message : "Failed to save plan";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
