import type { SupabaseClient } from "@supabase/supabase-js";

export async function getWhatsAppNumberLimit(
  supabase: SupabaseClient,
  accountId: string,
): Promise<number> {
  const { data: account, error: accountError } = await supabase
    .from("accounts")
    .select("current_plan_id")
    .eq("id", accountId)
    .maybeSingle();

  if (accountError) throw accountError;
  if (!account?.current_plan_id) return 1;

  const { data: plan, error: planError } = await supabase
    .from("subscription_plans")
    .select("whatsapp_number_limit")
    .eq("id", account.current_plan_id)
    .maybeSingle();

  if (planError) throw planError;

  const limit = Number(plan?.whatsapp_number_limit);
  return Number.isInteger(limit) && limit > 0 ? limit : 1;
}

export function canAddWhatsAppNumber(
  currentCount: number,
  numberLimit: number,
): boolean {
  return currentCount < numberLimit;
}
