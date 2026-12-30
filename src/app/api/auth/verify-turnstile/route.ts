import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return NextResponse.json(
      { error: "Turnstile is not configured" },
      { status: 503 },
    );
  }

  let token = "";
  try {
    const body = await request.json();
    token =
      typeof body?.token === "string" ? body.token.trim() : "";
  } catch {
    return NextResponse.json(
      { error: "Invalid verification request" },
      { status: 400 },
    );
  }

  if (!token) {
    return NextResponse.json(
      { error: "Human verification is required" },
      { status: 400 },
    );
  }

  const forwarded = request.headers.get("cf-connecting-ip");
  const form = new URLSearchParams({
    secret,
    response: token,
  });
  if (forwarded) form.set("remoteip", forwarded);

  let response: Response;
  try {
    response = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      },
    );
  } catch (error) {
    console.error("[turnstile] verification request failed:", error);
    return NextResponse.json(
      { error: "Human verification service unavailable" },
      { status: 502 },
    );
  }

  if (!response.ok) {
    return NextResponse.json(
      { error: "Human verification service unavailable" },
      { status: 502 },
    );
  }

  const result = await response.json() as {
    success?: boolean;
    ["error-codes"]?: string[];
  };
  if (!result.success) {
    return NextResponse.json(
      { error: "Human verification failed. Please try again." },
      { status: 403 },
    );
  }

  return NextResponse.json({ success: true });
}
