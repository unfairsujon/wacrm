-- Persist customer-message notifications and store browser push endpoints.

ALTER TABLE notifications
  ADD COLUMN IF NOT EXISTS message_id UUID REFERENCES messages(id) ON DELETE CASCADE;

ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'new_message'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_message
  ON notifications(user_id, message_id)
  WHERE message_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_account
  ON push_subscriptions(account_id, user_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON push_subscriptions FROM anon, authenticated;
GRANT ALL ON push_subscriptions TO service_role;

CREATE OR REPLACE FUNCTION notify_customer_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
  v_contact_id UUID;
  v_contact_name TEXT;
  v_preview TEXT;
BEGIN
  SELECT c.account_id, c.contact_id,
         COALESCE(NULLIF(BTRIM(ct.name), ''), ct.phone)
    INTO v_account_id, v_contact_id, v_contact_name
  FROM conversations c
  JOIN contacts ct ON ct.id = c.contact_id
  WHERE c.id = NEW.conversation_id;

  IF v_account_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_preview := LEFT(
    COALESCE(NULLIF(BTRIM(NEW.content_text), ''), '[' || NEW.content_type || ']'),
    180
  );

  INSERT INTO notifications (
    account_id, user_id, type, conversation_id, contact_id,
    actor_user_id, message_id, title, body
  )
  SELECT
    v_account_id,
    p.user_id,
    'new_message',
    NEW.conversation_id,
    v_contact_id,
    NULL,
    NEW.id,
    'New message from ' || COALESCE(v_contact_name, 'a customer'),
    v_preview
  FROM profiles p
  WHERE p.account_id = v_account_id
  ON CONFLICT (user_id, message_id) WHERE message_id IS NOT NULL DO NOTHING;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to create customer-message notifications for message %: %',
    NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

ALTER FUNCTION notify_customer_message() OWNER TO postgres;

DROP TRIGGER IF EXISTS on_customer_message_received ON messages;
CREATE TRIGGER on_customer_message_received
  AFTER INSERT ON messages
  FOR EACH ROW
  WHEN (NEW.sender_type = 'customer')
  EXECUTE FUNCTION notify_customer_message();
