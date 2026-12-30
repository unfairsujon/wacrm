-- New accounts start with a short, messaging-only trial. Existing account
-- timestamps and usage are intentionally left unchanged.
ALTER TABLE public.accounts
  ALTER COLUMN trial_ends_at SET DEFAULT (NOW() + INTERVAL '3 days'),
  ALTER COLUMN message_quota_limit SET DEFAULT 500,
  ALTER COLUMN current_plan_name SET DEFAULT 'Free Trial';

-- Count a message only after it has actually been inserted. This keeps
-- webhook retries idempotent when their message row conflicts with the
-- unique (conversation_id, message_id) index.
CREATE OR REPLACE FUNCTION public.increment_account_message_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
  v_updated_account_id UUID;
BEGIN
  SELECT c.account_id
    INTO v_account_id
    FROM public.conversations AS c
   WHERE c.id = NEW.conversation_id;

  IF v_account_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'message_account_not_found';
  END IF;

  UPDATE public.accounts AS a
     SET messages_used_this_period = COALESCE(a.messages_used_this_period, 0) + 1
   WHERE a.id = v_account_id
     AND COALESCE(a.messages_used_this_period, 0) < COALESCE(a.message_quota_limit, 0)
  RETURNING a.id INTO v_updated_account_id;

  IF v_updated_account_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'message_quota_exceeded';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_increment_account_usage ON public.messages;
CREATE TRIGGER messages_increment_account_usage
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.increment_account_message_usage();
