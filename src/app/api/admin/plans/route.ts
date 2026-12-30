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
    const {
      id,
      slug,
      name,
      price_bdt,
      message_limit,
      whatsapp_number_limit,
      days,
      features,
      feature_keys,
      is_active,
    } = body;
    const allowedSlugs = new Set(["basic", "standard", "premium", "ultra"]);
    if (slug && !allowedSlugs.has(slug)) {
      return NextResponse.json({ error: "Package slug is not supported" }, { status: 400 });
    }
    if (!Number.isInteger(price_bdt) || price_bdt < 0 ||
        !Number.isInteger(message_limit) || message_limit < 1 ||
        !Number.isInteger(whatsapp_number_limit) || whatsapp_number_limit < 1 ||
        !Number.isInteger(days) || days < 1) {
      return NextResponse.json({ error: "Invalid package pricing or limits" }, { status: 400 });
    }
    if (!Array.isArray(features) || features.some((item) => typeof item !== "string")) {
      return NextResponse.json({ error: "Features must be a text list" }, { status: 400 });
    }

    const admin = supabaseAdmin();

    if (id) {
      // Update
      const { data, error } = await admin
        .from("subscription_plans")
        .update({
          name,
          slug,
          price_bdt,
          message_limit,
          whatsapp_number_limit,
          days,
          features: features.map((item: string) => item.trim()).filter(Boolean),
          feature_keys: Array.isArray(feature_keys)
            ? feature_keys.filter((item: unknown) => typeof item === "string")
            : [],
          is_active,
        })
        .eq("id", id)
        .select()
        .single();

      if (error) throw error;
      await writePlatformAudit({
        actor,
        action: "subscription_plan_updated",
        targetType: "subscription_plan",
        targetId: id,
        metadata: {
          name,
          price_bdt,
          message_limit,
          whatsapp_number_limit,
          days,
          is_active,
        },
      });
      return NextResponse.json({ plan: data });
    } else {
      return NextResponse.json(
        { error: "Packages are fixed to Basic, Standard, Premium and Ultra" },
        { status: 400 },
      );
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
