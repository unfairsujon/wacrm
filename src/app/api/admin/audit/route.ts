import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/flows/admin-client";
import {
  NotPlatformAdminError,
  requirePlatformRole,
} from "@/lib/auth/platform-admin";

export async function GET(request: Request) {
  try {
    await requirePlatformRole("viewer");
    const url = new URL(request.url);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50), 1), 200);
    const { data, error } = await supabaseAdmin()
      .from("platform_admin_audit")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return NextResponse.json({ audit: data ?? [] });
  } catch (err) {
    if (err instanceof NotPlatformAdminError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load audit log" }, { status: 500 });
  }
}
