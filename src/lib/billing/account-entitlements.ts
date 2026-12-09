import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PLAN_FEATURES, type PlanFeatureKey } from "./feature-catalog";

export async function getAccountEntitlements(
  supabase: SupabaseClient,
  accountId: string,
) {
  const { data: account } = await supabase
    .from("accounts")
    .select("current_plan_id,feature_overrides,current_plan_name")
    .eq("id", accountId)
    .maybeSingle();

  let planSlug: string | null = null;
  if (account?.current_plan_id) {
    const { data: plan } = await supabase
      .from("subscription_plans")
      .select("slug,feature_keys")
      .eq("id", account.current_plan_id)
      .maybeSingle();
    planSlug = plan?.slug ?? null;
  }

  const overrides = (
    account?.feature_overrides && typeof account.feature_overrides === "object"
      ? account.feature_overrides
      : {}
  ) as Record<string, boolean>;

  const planFeatureKeys = (
    account?.current_plan_id
      ? await supabase
          .from("subscription_plans")
          .select("feature_keys")
          .eq("id", account.current_plan_id)
          .maybeSingle()
      : { data: null }
  ).data?.feature_keys as string[] | undefined;

  const features = new Set<PlanFeatureKey>(
    (planFeatureKeys?.length
      ? planFeatureKeys
      : DEFAULT_PLAN_FEATURES[planSlug ?? ""] ?? ["shared_inbox", "contacts"]) as PlanFeatureKey[],
  );
  for (const [key, enabled] of Object.entries(overrides)) {
    if (enabled) features.add(key as PlanFeatureKey);
    else features.delete(key as PlanFeatureKey);
  }
  return {
    planSlug,
    planName: account?.current_plan_name ?? null,
    features: [...features],
  };
}

export async function accountHasFeature(
  supabase: SupabaseClient,
  accountId: string,
  feature: string,
) {
  const entitlements = await getAccountEntitlements(supabase, accountId);
  return entitlements.features.includes(feature as never);
}
