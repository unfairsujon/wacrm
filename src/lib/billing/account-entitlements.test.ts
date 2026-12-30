import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAccountEntitlements } from "./account-entitlements";

function makeSupabase(account: Record<string, unknown> | null, plan?: Record<string, unknown>) {
  return {
    from(table: string) {
      const builder: Record<string, unknown> = {};
      const chain = () => builder;
      builder.select = chain;
      builder.eq = chain;
      builder.maybeSingle = async () => ({
        data: table === "accounts" ? account : plan ?? null,
        error: null,
      });
      return builder;
    },
  } as unknown as SupabaseClient;
}

describe("getAccountEntitlements", () => {
  it("limits an active free trial to shared messaging despite feature overrides", async () => {
    const result = await getAccountEntitlements(
      makeSupabase(
        {
          current_plan_id: null,
          current_plan_name: "Free Trial",
          feature_overrides: { contacts: true, api: true },
          trial_ends_at: new Date(Date.now() + 60_000).toISOString(),
          subscription_active_until: null,
          is_banned: false,
          is_paused: false,
        },
      ),
      "acct-1",
    );

    expect(result.planSlug).toBe("free_trial");
    expect(result.features).toEqual(["shared_inbox"]);
    expect(result.billingAccess.hasActiveAccess).toBe(true);
  });

  it("does not grant entitlements after both trial and paid subscription expire", async () => {
    const result = await getAccountEntitlements(
      makeSupabase({
        current_plan_id: "plan-1",
        current_plan_name: "Premium",
        feature_overrides: {},
        trial_ends_at: "2020-01-01T00:00:00.000Z",
        subscription_active_until: null,
        is_banned: false,
        is_paused: false,
      }),
      "acct-1",
    );

    expect(result.features).toEqual([]);
    expect(result.billingAccess.hasActiveAccess).toBe(false);
  });

  it("uses the active paid plan's feature list and overrides", async () => {
    const result = await getAccountEntitlements(
      makeSupabase(
        {
          current_plan_id: "plan-1",
          current_plan_name: "Premium",
          feature_overrides: { ai: false, contacts: true },
          trial_ends_at: "2020-01-01T00:00:00.000Z",
          subscription_active_until: new Date(Date.now() + 60_000).toISOString(),
          is_banned: false,
          is_paused: false,
        },
        { slug: "premium", feature_keys: ["shared_inbox", "ai"] },
      ),
      "acct-1",
    );

    expect(result.features).toEqual(["shared_inbox", "contacts"]);
  });
});
