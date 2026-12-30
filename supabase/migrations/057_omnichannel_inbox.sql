-- Add shared inbox support for Meta Messenger, Instagram, and Telegram.

CREATE TABLE IF NOT EXISTS public.channel_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('facebook', 'instagram', 'telegram')),
  external_account_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  access_token_encrypted TEXT NOT NULL,
  webhook_secret_encrypted TEXT,
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'disconnected')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, platform, external_account_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_connections_account_platform
  ON public.channel_connections (account_id, platform, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_connections_telegram_bot_unique
  ON public.channel_connections (external_account_id)
  WHERE platform = 'telegram';

ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.channel_connections FROM anon, authenticated;
GRANT ALL ON public.channel_connections TO service_role;

CREATE TABLE IF NOT EXISTS public.channel_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  channel_connection_id UUID NOT NULL
    REFERENCES public.channel_connections(id) ON DELETE CASCADE,
  external_user_id TEXT NOT NULL,
  contact_id UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  display_name TEXT,
  username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (channel_connection_id, external_user_id)
);

CREATE INDEX IF NOT EXISTS idx_channel_identities_contact
  ON public.channel_identities (account_id, contact_id);

ALTER TABLE public.channel_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.channel_identities FROM anon, authenticated;
GRANT ALL ON public.channel_identities TO service_role;

CREATE OR REPLACE FUNCTION public.upsert_channel_contact(
  p_account_id UUID,
  p_user_id UUID,
  p_channel_connection_id UUID,
  p_external_user_id TEXT,
  p_display_name TEXT,
  p_username TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.channel_connections
    WHERE id = p_channel_connection_id
      AND account_id = p_account_id
      AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Channel connection does not belong to the account';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_channel_connection_id::TEXT || ':' || p_external_user_id, 0)
  );

  SELECT contact_id INTO v_contact_id
  FROM public.channel_identities
  WHERE channel_connection_id = p_channel_connection_id
    AND external_user_id = p_external_user_id;

  IF v_contact_id IS NOT NULL THEN
    UPDATE public.contacts
    SET name = COALESCE(NULLIF(BTRIM(name), ''), NULLIF(BTRIM(p_display_name), '')),
        updated_at = NOW()
    WHERE id = v_contact_id;

    UPDATE public.channel_identities
    SET display_name = COALESCE(NULLIF(BTRIM(p_display_name), ''), display_name),
        username = COALESCE(NULLIF(BTRIM(p_username), ''), username),
        updated_at = NOW()
    WHERE channel_connection_id = p_channel_connection_id
      AND external_user_id = p_external_user_id;

    RETURN v_contact_id;
  END IF;

  INSERT INTO public.contacts (user_id, account_id, phone, name)
  VALUES (
    p_user_id,
    p_account_id,
    '',
    NULLIF(BTRIM(p_display_name), '')
  )
  RETURNING id INTO v_contact_id;

  INSERT INTO public.channel_identities (
    account_id,
    channel_connection_id,
    external_user_id,
    contact_id,
    display_name,
    username
  )
  VALUES (
    p_account_id,
    p_channel_connection_id,
    p_external_user_id,
    v_contact_id,
    NULLIF(BTRIM(p_display_name), ''),
    NULLIF(BTRIM(p_username), '')
  );

  RETURN v_contact_id;
END;
$$;

ALTER FUNCTION public.upsert_channel_contact(UUID, UUID, UUID, TEXT, TEXT, TEXT)
  OWNER TO postgres;
REVOKE ALL ON FUNCTION public.upsert_channel_contact(UUID, UUID, UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_channel_contact(UUID, UUID, UUID, TEXT, TEXT, TEXT)
  TO service_role;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'facebook', 'instagram', 'telegram')),
  ADD COLUMN IF NOT EXISTS channel_connection_id UUID
    REFERENCES public.channel_connections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_peer_id TEXT,
  ADD COLUMN IF NOT EXISTS external_thread_id TEXT,
  ADD COLUMN IF NOT EXISTS thread_type TEXT NOT NULL DEFAULT 'message'
    CHECK (thread_type IN ('message', 'comment')),
  ADD COLUMN IF NOT EXISTS channel_context JSONB NOT NULL DEFAULT '{}'::jsonb;

DROP INDEX IF EXISTS public.idx_conversations_account_contact;

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_account_contact_whatsapp
  ON public.conversations (account_id, contact_id)
  WHERE channel = 'whatsapp';

CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_channel_thread_identity
  ON public.conversations (
    account_id,
    channel_connection_id,
    external_peer_id,
    thread_type,
    COALESCE(external_thread_id, '')
  )
  WHERE channel <> 'whatsapp'
    AND channel_connection_id IS NOT NULL
    AND external_peer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_account_channel_activity
  ON public.conversations (account_id, channel, last_message_at DESC);

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS external_message_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_external_id_per_conversation
  ON public.messages (conversation_id, external_message_id)
  WHERE external_message_id IS NOT NULL;
