import { NextResponse } from "next/server";

import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { getAccountEntitlements } from "@/lib/billing/account-entitlements";
import { PLAN_FEATURES } from "@/lib/billing/feature-catalog";

export async function GET() {
  try {
    const ctx = await getCurrentAccount();
    const entitlements = await getAccountEntitlements(ctx.supabase, ctx.accountId);
    return NextResponse.json({
      planSlug: entitlements.planSlug,
      planName: entitlements.planName,
      features: entitlements.features,
      catalog: PLAN_FEATURES,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
