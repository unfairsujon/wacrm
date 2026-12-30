CREATE TABLE IF NOT EXISTS public.ai_reply_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  inbound_message_id uuid NOT NULL UNIQUE REFERENCES public.messages(id) ON DELETE CASCADE,
  config_owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'handed_off', 'skipped', 'failed')),
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ai_reply_queue_due
  ON public.ai_reply_queue(run_at) WHERE status = 'pending';

ALTER TABLE public.ai_reply_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_reply_queue FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_reply_queue TO service_role;
