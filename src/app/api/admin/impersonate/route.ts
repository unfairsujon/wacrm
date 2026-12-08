import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformAdminError,
  requirePlatformRole,
  writePlatformAudit,
} from "@/lib/auth/platform-admin";

export async function POST(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json() as { accountId?: string; reason?: string };
    if (!body.accountId) {
      return NextResponse.json({ error: "Account ID is required" }, { status: 400 });
    }
    const reason = body.reason?.trim();
    if (!reason) {
      return NextResponse.json({ error: "Impersonation reason is required" }, { status: 400 });
    }

    const admin = supabaseAdmin();
    const { data: account, error: accountError } = await admin
      .from("accounts")
      .select("id,name,owner_user_id")
      .eq("id", body.accountId)
      .maybeSingle();
    if (accountError) throw accountError;
    if (!account?.owner_user_id) {
      return NextResponse.json({ error: "Customer account owner was not found" }, { status: 404 });
    }

    const ownerResult =
      await admin.auth.admin.getUserById(account.owner_user_id);
    const owner = ownerResult.data?.user;
    const ownerError = ownerResult.error;
    if (ownerError) throw ownerError;
    if (!owner?.email) {
      return NextResponse.json({ error: "Customer owner email was not found" }, { status: 404 });
    }

    const redirectTo =
      `${process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") || ""}/dashboard`;
    const { data: link, error: linkError } =
      await admin.auth.admin.generateLink({
        type: "magiclink",
        email: owner.email,
        options: {
          redirectTo,
        },
      });
    if (linkError) throw linkError;
    if (!link?.properties?.action_link) {
      return NextResponse.json({ error: "Could not create the secure account link" }, { status: 500 });
    }

    await writePlatformAudit({
      actor,
      action: "customer_impersonation_started",
      targetType: "account",
      targetId: body.accountId,
      metadata: { accountName: account.name, reason },
    });

    return NextResponse.json({
      success: true,
      actionLink: link.properties.action_link,
    });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/impersonate]", err);
    return NextResponse.json({ error: "Failed to start customer impersonation" }, { status: 500 });
  }
}
