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
    const { data, error } = await supabaseAdmin()
      .from("platform_settings")
      .select("key,value")
      .in("key", ["payment_receive_number", "payment_methods", "currency"]);
    if (error) throw error;
    return NextResponse.json({
      settings: Object.fromEntries((data ?? []).map((row) => [row.key, row.value])),
    });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load billing settings" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json() as {
      paymentReceiveNumber?: unknown;
      paymentMethods?: unknown;
      currency?: unknown;
    };
    const paymentReceiveNumber =
      typeof body.paymentReceiveNumber === "string"
        ? body.paymentReceiveNumber.trim()
        : "";
    if (!paymentReceiveNumber || !/^[0+\d\s-]{6,20}$/.test(paymentReceiveNumber)) {
      return NextResponse.json({ error: "Invalid payment receive number" }, { status: 400 });
    }
    const methods = Array.isArray(body.paymentMethods)
      ? body.paymentMethods.filter((item) => item === "bkash" || item === "nagad")
      : [];
    if (methods.length === 0) {
      return NextResponse.json({ error: "Select at least one payment method" }, { status: 400 });
    }
    const currency =
      typeof body.currency === "string" && ["BDT", "USD", "OTHER"].includes(body.currency)
        ? body.currency
        : "BDT";
    const rows = [
      { key: "payment_receive_number", value: paymentReceiveNumber, updated_at: new Date().toISOString() },
      { key: "payment_methods", value: methods.join(","), updated_at: new Date().toISOString() },
      { key: "currency", value: currency, updated_at: new Date().toISOString() },
    ];
    const { error } = await supabaseAdmin()
      .from("platform_settings")
      .upsert(rows, { onConflict: "key" });
    if (error) throw error;
    await writePlatformAudit({
      actor,
      action: "billing_settings_updated",
      targetType: "billing",
      metadata: { paymentReceiveNumber, paymentMethods: methods, currency },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save billing settings" }, { status: 500 });
  }
}
