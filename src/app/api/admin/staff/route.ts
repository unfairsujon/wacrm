import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformAdminError,
  requirePlatformRole,
  writePlatformAudit,
  type PlatformRole,
} from "@/lib/auth/platform-admin";

const STAFF_ROLES = new Set<PlatformRole>(["admin", "support", "finance", "viewer"]);

export async function GET() {
  try {
    await requirePlatformRole("admin");
    const admin = supabaseAdmin();
    const { data, error } = await admin
      .from("platform_admin_members")
      .select("user_id,role,created_at,updated_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ staff: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load staff" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json() as { email?: string; role?: PlatformRole; userId?: string };
    const role = body.role;
    if (!role || !STAFF_ROLES.has(role)) {
      return NextResponse.json({ error: "Invalid staff role" }, { status: 400 });
    }

    let userId = body.userId?.trim();
    if (!userId) {
      const email = body.email?.trim();
      if (!email) return NextResponse.json({ error: "Email is required" }, { status: 400 });
      const { data, error } = await supabaseAdmin().auth.admin.listUsers();
      if (error) throw error;
      const user = data.users.find((item) => item.email?.toLowerCase() === email.toLowerCase());
      if (!user) return NextResponse.json({ error: "The account must exist before staff access is granted" }, { status: 404 });
      userId = user.id;
    }

    const ownerEmail = process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
    const { data: user } = await supabaseAdmin().auth.admin.getUserById(userId);
    if (ownerEmail && user.user?.email?.toLowerCase() === ownerEmail) {
      return NextResponse.json({ error: "The owner role cannot be changed" }, { status: 403 });
    }

    const { error } = await supabaseAdmin()
      .from("platform_admin_members")
      .upsert({
        user_id: userId,
        role,
        created_by_user_id: actor.userId,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
    if (error) throw error;
    await writePlatformAudit({
      actor,
      action: "platform_staff_role_updated",
      targetType: "platform_user",
      targetId: userId,
      metadata: { role },
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[POST /api/admin/staff]", err);
    return NextResponse.json({ error: "Failed to update staff role" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await requirePlatformRole("admin");
    const body = await request.json() as { userId?: string };
    if (!body.userId) return NextResponse.json({ error: "User ID is required" }, { status: 400 });

    const { data: user } = await supabaseAdmin().auth.admin.getUserById(body.userId);
    const ownerEmail = process.env.PLATFORM_OWNER_EMAIL?.trim().toLowerCase();
    if (ownerEmail && user.user?.email?.toLowerCase() === ownerEmail) {
      return NextResponse.json({ error: "The owner role cannot be removed" }, { status: 403 });
    }

    const { error } = await supabaseAdmin()
      .from("platform_admin_members")
      .delete()
      .eq("user_id", body.userId);
    if (error) throw error;
    await writePlatformAudit({
      actor,
      action: "platform_staff_removed",
      targetType: "platform_user",
      targetId: body.userId,
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to remove staff role" }, { status: 500 });
  }
}
