import { SupabaseClient } from '@supabase/supabase-js'

export async function logAutomationError(
  supabase: SupabaseClient,
  accountId: string,
  error: Error | unknown,
  context: Record<string, unknown>
) {
  try {
    const errorMessage = error instanceof Error ? error.message : String(error)

    await supabase
      .from('automation_logs')
      .insert({
        account_id: accountId,
        level: 'error',
        message: errorMessage,
        context: context,
        created_at: new Date().toISOString()
      })
  } catch (logErr) {
    // লগিং করতে গিয়ে এরর হলে সেটি কনসোলে ফেলা যাতে ওয়েবুক রেসপন্স নষ্ট না হয়
    console.error('[AutomationLogger] Critical error logging failed:', logErr)
  }
}
