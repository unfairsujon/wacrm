import { SupabaseClient } from '@supabase/supabase-js'

// সেনসিটিভ ডেটা মাস্ক করার লিস্ট
const SENSITIVE_KEYS = ['password', 'token', 'key', 'secret', 'authorization', 'access_token'];

function maskSensitiveData(obj: Record<string, unknown>): Record<string, unknown> {
  const masked: Record<string, unknown> = { ...obj };
  for (const key in masked) {
    if (SENSITIVE_KEYS.some(sk => key.toLowerCase().includes(sk))) {
      masked[key] = '***MASKED***';
    } else if (typeof masked[key] === 'object' && masked[key] !== null) {
      masked[key] = maskSensitiveData(masked[key] as Record<string, unknown>);
    }
  }
  return masked;
}

export async function logAutomationError(
  supabase: SupabaseClient,
  accountId: string,
  error: Error | unknown,
  context: Record<string, unknown>
) {
  try {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const sanitizedContext = maskSensitiveData(context);

    await supabase
      .from('automation_logs')
      .insert({
        account_id: accountId,
        level: 'error',
        message: errorMessage,
        context: sanitizedContext,
        created_at: new Date().toISOString()
      });
  } catch (logErr) {
    console.error('[AutomationLogger] Critical error logging failed:', logErr);
  }
}
