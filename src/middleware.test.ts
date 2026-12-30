import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// --- Scenario knobs the mock reads -----------------------------------------
// `mockUser`         — what getUser() resolves to (a refreshed session ⇒ user,
//                      or null for the logged-out path).
// `refreshedCookies` — cookies Supabase writes via setAll() during getUser(),
//                      i.e. the freshly *rotated* auth token. The whole point
//                      of the test is that these must survive onto whatever
//                      response the middleware returns — including redirects.
let mockUser: { id: string } | null = null;
let authGetUserCount = 0;
let profileQueryCount = 0;
let accountQueryCount = 0;
let refreshedCookies: Array<{
  name: string;
  value: string;
  options: Record<string, unknown>;
}> = [];

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: { setAll: (c: typeof refreshedCookies) => void };
    },
  ) => ({
    auth: {
      getUser: async () => {
        authGetUserCount += 1;
        if (refreshedCookies.length) opts.cookies.setAll(refreshedCookies);
        return { data: { user: mockUser } };
      },
    },
    from: vi.fn((table: string) => {
      if (table === "profiles") profileQueryCount += 1;
      if (table === "accounts") accountQueryCount += 1;
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(() => ({
              data: table === "profiles"
                ? {
                    account_id: "test-account",
                    accounts: {
                      trial_ends_at: "2099-01-01",
                      subscription_active_until: null,
                      is_banned: false,
                      is_paused: false,
                      message_quota_limit: 500,
                      messages_used_this_period: 0,
                    },
                  }
                : {
                    current_plan_id: null,
                    current_plan_name: "Free Trial",
                    feature_overrides: {},
                    trial_ends_at: "2099-01-01",
                    subscription_active_until: null,
                    is_banned: false,
                    is_paused: false,
                  },
              error: null,
            }))
          }))
        }))
      };
    }),
  }),
}));

// Imported after the mock is registered.
const { proxy } = await import("./proxy");

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  mockUser = null;
  authGetUserCount = 0;
  profileQueryCount = 0;
  accountQueryCount = 0;
  refreshedCookies = [];
});

afterEach(() => vi.clearAllMocks());

const ROTATED = {
  name: "sb-test-auth-token",
  value: "rotated-refresh-token",
  options: { path: "/", httpOnly: true },
};

describe("proxy — refreshed auth cookies survive redirects", () => {
  it.each(["/privacy", "/terms", "/data-deletion"])(
    "skips auth checks for public policy route %s",
    async (path) => {
      const res = await proxy(new NextRequest(`https://app.test${path}`));

      expect(res.status).toBe(200);
      expect(authGetUserCount).toBe(0);
    },
  );

  it("carries the rotated token when redirecting a signed-in user off /login", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await proxy(
      new NextRequest("https://app.test/login"),
    );

    // Redirect to /inbox…
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/inbox");
    // …and the rotated cookie MUST ride along, otherwise the browser keeps
    // replaying the now-consumed refresh token and the session wedges until
    // the user manually clears cookies.
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it("carries the rotated token when redirecting an unauth user to /login", async () => {
    mockUser = null;
    // Even on the logged-out path getUser() may emit cookie writes (e.g.
    // clearing a dead session); those must not be dropped on the redirect.
    refreshedCookies = [{ ...ROTATED, value: "cleared" }];

    const res = await proxy(
      new NextRequest("https://app.test/dashboard"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.cookies.get(ROTATED.name)?.value).toBe("cleared");
  });

  it("redirects a signed-in user with an invite token to /join/<token>", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await proxy(
      new NextRequest("https://app.test/login?invite=abc123"),
    );

    expect(res.headers.get("location")).toContain("/join/abc123");
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it("passes through (no redirect) for a signed-in user on a protected page", async () => {
    mockUser = { id: "user-1" };
    refreshedCookies = [ROTATED];

    const res = await proxy(
      new NextRequest("https://app.test/dashboard"),
    );

    // No redirect — the normal NextResponse.next() already carries cookies.
    expect(res.headers.get("location")).toBeNull();
    expect(res.cookies.get(ROTATED.name)?.value).toBe(ROTATED.value);
  });

  it("redirects a trial user away from a feature not included in the trial", async () => {
    mockUser = { id: "user-1" };

    const res = await proxy(
      new NextRequest("https://app.test/contacts"),
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/billing");
    expect(res.headers.get("location")).toContain("required_feature=contacts");
  });

  it("reuses feature entitlements for the inbox billing gate", async () => {
    mockUser = { id: "user-1" };

    const res = await proxy(
      new NextRequest("https://app.test/inbox?c=conversation-1"),
    );

    expect(res.status).toBe(200);
    expect(profileQueryCount).toBe(1);
    expect(accountQueryCount).toBe(1);
  });
});
