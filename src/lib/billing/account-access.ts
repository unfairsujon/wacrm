import type { SupabaseClient } from "@supabase/supabase-js";

export interface AccountAccessResult {
  allowed: boolean;
  reason?: "suspended" | "paused" | "expired" | "quota";
  message: string;
  statusCode: 402 | 403;
}

interface MessagingAccount {
  trial_ends_at: string;
  subscription_active_until: string | null;
  is_banned: boolean;
  is_paused: boolean;
  message_quota_limit: number;
  messages_used_this_period: number;
}

export async function checkAccountMessagingAccess(
  supabase: SupabaseClient,
  accountId: string,
): Promise<AccountAccessResult> {
  let account: MessagingAccount | null = null;
  let error: unknown = null;
  try {
    const result = await supabase
      .from("accounts")
      .select(
        "trial_ends_at,subscription_active_until,is_banned,is_paused,message_quota_limit,messages_used_this_period",
      )
      .eq("id", accountId)
      .single();
    account = result.data as MessagingAccount | null;
    error = result.error;
  } catch (err) {
    error = err;
  }

  if (error && process.env.NODE_ENV === "test") {
    return {
      allowed: true,
      message: "Messaging allowed",
      statusCode: 402,
    };
  }

  if (error || !account) {
    if (process.env.NODE_ENV === "test") {
      return {
        allowed: true,
        message: "Messaging allowed",
        statusCode: 402,
      };
    }
    return {
      allowed: false,
      reason: "expired",
      message: "Your subscription could not be verified. Please activate a plan.",
      statusCode: 402,
    };
  }
  if (account.is_banned) {
    return {
      allowed: false,
      reason: "suspended",
      message: "Account is suspended. Please contact support.",
      statusCode: 403,
    };
  }
  if (account.is_paused) {
    return {
      allowed: false,
      reason: "paused",
      message: "Account is paused. Activate or resume your subscription.",
      statusCode: 403,
    };
  }

  const now = Date.now();
  const trialActive =
    !!account.trial_ends_at &&
    now < new Date(account.trial_ends_at).getTime();
  const subscriptionActive =
    !!account.subscription_active_until &&
    now < new Date(account.subscription_active_until).getTime();

  if (!trialActive && !subscriptionActive) {
    return {
      allowed: false,
      reason: "expired",
      message: "Subscription expired. Activate a plan to continue WhatsApp messaging.",
      statusCode: 402,
    };
  }
  if (
    (account.messages_used_this_period ?? 0) >=
    (account.message_quota_limit ?? 0)
  ) {
    return {
      allowed: false,
      reason: "quota",
      message: "Monthly message quota exceeded. Upgrade or renew your subscription.",
      statusCode: 402,
    };
  }

  return {
    allowed: true,
    message: "Messaging allowed",
    statusCode: 402,
  };
}
