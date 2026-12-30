import { NextResponse } from "next/server";

import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/flows/admin-client";

export async function GET() {
  try {
    await getCurrentAccount();
    const admin = supabaseAdmin();
    const [plansResult, settingsResult] = await Promise.all([
      admin
        .from("subscription_plans")
        .select("id,name,slug,price_bdt,message_limit,whatsapp_number_limit,days,features,is_active,sort_order")
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
      admin
        .from("platform_settings")
        .select("key,value")
        .in("key", ["payment_receive_number", "payment_methods", "currency"]),
    ]);

    if (plansResult.error) throw plansResult.error;
    if (settingsResult.error) throw settingsResult.error;

    const settings = Object.fromEntries(
      (settingsResult.data ?? []).map((row: { key: string; value: string }) => [row.key, row.value]),
    );

    const response = NextResponse.json({
      plans: (plansResult.data ?? []).map((plan: {
        id: string;
        slug: string;
        name: string;
        price_bdt: number;
        message_limit: number;
        whatsapp_number_limit: number;
        days: number;
        features: string[] | null;
      }) => ({
        id: plan.id,
        slug: plan.slug,
        name: plan.name,
        priceBdt: plan.price_bdt,
        messageLimit: plan.message_limit,
        whatsappNumberLimit: plan.whatsapp_number_limit,
        days: plan.days,
        features: plan.features ?? [],
      })),
      paymentReceiveNumber: settings.payment_receive_number ?? "01745479863",
      paymentMethods: (settings.payment_methods ?? "bkash,nagad")
        .split(",")
        .map((value: string) => value.trim())
        .filter((value) => value === "bkash" || value === "nagad"),
      currency: settings.currency ?? "BDT",
    });
    response.headers.set("Cache-Control", "no-store, max-age=0");
    return response;
  } catch (err) {
    return toErrorResponse(err);
  }
}
