CREATE TABLE public.message_usage_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_assigned_at TIMESTAMPTZ,
  reserved_count INTEGER NOT NULL CHECK (reserved_count > 0),
  sent_count INTEGER,
  status TEXT NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'settled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at TIMESTAMPTZ,
  CHECK (sent_count IS NULL OR (sent_count >= 0 AND sent_count <= reserved_count)),
  CHECK (
    (status = 'reserved' AND sent_count IS NULL AND settled_at IS NULL)
    OR (status = 'settled' AND sent_count IS NOT NULL AND settled_at IS NOT NULL)
  )
);

CREATE INDEX message_usage_reservations_active_account_idx
  ON public.message_usage_reservations(account_id, plan_assigned_at)
  WHERE status = 'reserved';

ALTER TABLE public.message_usage_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.message_usage_reservations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.reserve_broadcast_message_usage(
  p_account_id UUID,
  p_user_id UUID,
  p_message_count INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.accounts%ROWTYPE;
  v_reserved_count BIGINT;
  v_expired_reserved_count BIGINT;
  v_reservation_id UUID;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
     OR p_user_id IS NULL
     OR NOT EXISTS (
    SELECT 1
      FROM public.profiles AS p
     WHERE p.user_id = p_user_id
       AND p.account_id = p_account_id
       AND p.account_role IN ('owner', 'admin', 'agent')
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'broadcast_quota_reservation_forbidden';
  END IF;

  IF p_message_count IS NULL OR p_message_count <= 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'broadcast_message_count_must_be_positive';
  END IF;

  SELECT *
    INTO v_account
    FROM public.accounts
   WHERE id = p_account_id
   FOR UPDATE;

  IF NOT FOUND
     OR COALESCE(v_account.is_banned, FALSE)
     OR COALESCE(v_account.is_paused, FALSE)
     OR (
       (v_account.trial_ends_at IS NULL OR v_account.trial_ends_at <= NOW())
       AND (
         v_account.subscription_active_until IS NULL
         OR v_account.subscription_active_until <= NOW()
       )
     ) THEN
    RETURN NULL;
  END IF;

  -- Treat abandoned reservations as sent after the request window so they
  -- cannot block capacity forever or reopen quota after an uncertain send.
  SELECT COALESCE(SUM(r.reserved_count), 0)
    INTO v_expired_reserved_count
    FROM public.message_usage_reservations AS r
   WHERE r.account_id = p_account_id
     AND r.status = 'reserved'
     AND r.plan_assigned_at IS NOT DISTINCT FROM v_account.plan_assigned_at
     AND r.created_at < NOW() - INTERVAL '15 minutes';

  IF v_expired_reserved_count > 0 THEN
    UPDATE public.accounts
       SET messages_used_this_period =
         COALESCE(messages_used_this_period, 0) + v_expired_reserved_count
     WHERE id = p_account_id;

    v_account.messages_used_this_period :=
      COALESCE(v_account.messages_used_this_period, 0) + v_expired_reserved_count;
  END IF;

  UPDATE public.message_usage_reservations
     SET status = 'settled',
         sent_count = reserved_count,
         settled_at = NOW()
   WHERE account_id = p_account_id
     AND status = 'reserved'
     AND created_at < NOW() - INTERVAL '15 minutes';

  SELECT COALESCE(SUM(r.reserved_count), 0)
    INTO v_reserved_count
    FROM public.message_usage_reservations AS r
   WHERE r.account_id = p_account_id
     AND r.status = 'reserved'
     AND r.plan_assigned_at IS NOT DISTINCT FROM v_account.plan_assigned_at;

  IF COALESCE(v_account.messages_used_this_period, 0)::BIGINT
     + v_reserved_count
     + p_message_count
     > COALESCE(v_account.message_quota_limit, 0)::BIGINT THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.message_usage_reservations (
    account_id,
    user_id,
    plan_assigned_at,
    reserved_count
  )
  VALUES (
    p_account_id,
    p_user_id,
    v_account.plan_assigned_at,
    p_message_count
  )
  RETURNING id INTO v_reservation_id;

  RETURN v_reservation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_broadcast_message_usage(
  p_reservation_id UUID,
  p_user_id UUID,
  p_sent_count INTEGER
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reservation public.message_usage_reservations%ROWTYPE;
  v_current_plan_assigned_at TIMESTAMPTZ;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' OR p_user_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'broadcast_quota_settlement_forbidden';
  END IF;

  IF p_sent_count IS NULL OR p_sent_count < 0 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'broadcast_sent_count_must_be_nonnegative';
  END IF;

  SELECT *
    INTO v_reservation
    FROM public.message_usage_reservations
   WHERE id = p_reservation_id
     AND user_id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  IF p_sent_count > v_reservation.reserved_count THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'broadcast_sent_count_exceeds_reservation';
  END IF;

  IF v_reservation.status = 'settled' THEN
    RETURN v_reservation.sent_count = p_sent_count;
  END IF;

  SELECT a.plan_assigned_at
    INTO v_current_plan_assigned_at
    FROM public.accounts AS a
   WHERE a.id = v_reservation.account_id
   FOR UPDATE;

  IF FOUND
     AND v_current_plan_assigned_at IS NOT DISTINCT FROM v_reservation.plan_assigned_at THEN
    UPDATE public.accounts
       SET messages_used_this_period =
         COALESCE(messages_used_this_period, 0) + p_sent_count
     WHERE id = v_reservation.account_id;
  END IF;

  UPDATE public.message_usage_reservations
     SET status = 'settled',
         sent_count = p_sent_count,
         settled_at = NOW()
   WHERE id = p_reservation_id;

  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.increment_account_message_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
  v_plan_assigned_at TIMESTAMPTZ;
  v_reserved_count BIGINT;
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

  SELECT a.plan_assigned_at
    INTO v_plan_assigned_at
    FROM public.accounts AS a
   WHERE a.id = v_account_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'message_account_not_found';
  END IF;

  SELECT COALESCE(SUM(r.reserved_count), 0)
    INTO v_reserved_count
    FROM public.message_usage_reservations AS r
   WHERE r.account_id = v_account_id
     AND r.status = 'reserved'
     AND r.plan_assigned_at IS NOT DISTINCT FROM v_plan_assigned_at;

  UPDATE public.accounts AS a
     SET messages_used_this_period = COALESCE(a.messages_used_this_period, 0) + 1
   WHERE a.id = v_account_id
     AND COALESCE(a.messages_used_this_period, 0)::BIGINT + v_reserved_count
         < COALESCE(a.message_quota_limit, 0)::BIGINT
  RETURNING a.id INTO v_updated_account_id;

  IF v_updated_account_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'message_quota_exceeded';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_broadcast_message_usage(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_broadcast_message_usage(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_broadcast_message_usage(UUID, UUID, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_broadcast_message_usage(UUID, UUID, INTEGER) TO service_role;
