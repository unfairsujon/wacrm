import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_PLAN_FEATURES, type PlanFeatureKey } from "./feature-catalog";

interface AccountEntitlementsRow {
  current_plan_id: string | null;
  current_plan_name: string | null;
  feature_overrides: unknown;
  trial_ends_at: string | null;
  subscription_active_until: string | null;
  is_banned: boolean | null;
  is_paused: boolean | null;
}

interface PlanEntitlementsRow {
  slug: string | null;
  feature_keys: string[] | null;
}

export interface AccountBillingAccess {
  hasActiveAccess: boolean;
  trialEndsAt: string | null;
  subscriptionActiveUntil: string | null;
  isBanned: boolean;
  isPaused: boolean;
}

function isActive(until: string | null | undefined, now: number): boolean {
  return !!until && new Date(until).getTime() > now;
}

export function resolveAccountEntitlements(
  account: AccountEntitlementsRow | null,
  plan: PlanEntitlementsRow | null = null,
  now = Date.now(),
) {
  const billingAccess: AccountBillingAccess = account
    ? {
        hasActiveAccess:
          !account.is_banned &&
          !account.is_paused &&
          (isActive(account.subscription_active_until, now) ||
            isActive(account.trial_ends_at, now)),
        trialEndsAt: account.trial_ends_at,
        subscriptionActiveUntil: account.subscription_active_until,
        isBanned: !!account.is_banned,
        isPaused: !!account.is_paused,
      }
    : {
        hasActiveAccess: false,
        trialEndsAt: null,
        subscriptionActiveUntil: null,
        isBanned: false,
        isPaused: false,
      };

  if (!account) {
    return {
      planSlug: null,
      planName: null,
      features: [] as PlanFeatureKey[],
      billingAccess,
    };
  }

  const row = account;
  const paidSubscriptionActive = isActive(row.subscription_active_until, now);
  const trialActive = isActive(row.trial_ends_at, now);

  if (row.is_banned || row.is_paused || (!paidSubscriptionActive && !trialActive)) {
    return {
      planSlug: null,
      planName: row.current_plan_name,
      features: [] as PlanFeatureKey[],
      billingAccess,
    };
  }

  if (!paidSubscriptionActive) {
    return {
      planSlug: "free_trial",
      planName: "Free Trial",
      features: ["shared_inbox"] as PlanFeatureKey[],
      billingAccess,
    };
  }

  const planSlug = plan?.slug ?? null;
  const planFeatureKeys = plan?.feature_keys ?? undefined;

  const overrides =
    row.feature_overrides &&
    typeof row.feature_overrides === "object" &&
    !Array.isArray(row.feature_overrides)
      ? (row.feature_overrides as Record<string, boolean>)
      : {};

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
    planName: row.current_plan_name ?? null,
    features: [...features],
    billingAccess,
  };
}

export async function getAccountEntitlements(
  supabase: SupabaseClient,
  accountId: string,
) {
  const { data: account, error: accountError } = await supabase
    .from("accounts")
    .select(
      "current_plan_id,feature_overrides,current_plan_name,trial_ends_at,subscription_active_until,is_banned,is_paused",
    )
    .eq("id", accountId)
    .maybeSingle();

  if (accountError) {
    throw new Error(`Failed to load account entitlements: ${accountError.message}`);
  }

  const row = account as AccountEntitlementsRow | null;
  const now = Date.now();
  const hasActivePaidSubscription =
    !!row &&
    !row.is_banned &&
    !row.is_paused &&
    isActive(row.subscription_active_until, now);

  let plan: PlanEntitlementsRow | null = null;
  if (row && hasActivePaidSubscription && row.current_plan_id) {
    const { data, error: planError } = await supabase
      .from("subscription_plans")
      .select("slug,feature_keys")
      .eq("id", row.current_plan_id)
      .maybeSingle();
    if (planError) {
      throw new Error(`Failed to load subscription plan entitlements: ${planError.message}`);
    }
    plan = data as PlanEntitlementsRow | null;
  }

  return resolveAccountEntitlements(row, plan, now);
}

export async function accountHasFeature(
  supabase: SupabaseClient,
  accountId: string,
  feature: string,
) {
  const entitlements = await getAccountEntitlements(supabase, accountId);
  return entitlements.features.includes(feature as PlanFeatureKey);
}
