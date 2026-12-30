ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS whatsapp_number_limit INTEGER;

UPDATE subscription_plans
SET whatsapp_number_limit = CASE slug
  WHEN 'basic' THEN 1
  WHEN 'standard' THEN 2
  WHEN 'premium' THEN 5
  WHEN 'ultra' THEN 10
  ELSE 1
END
WHERE whatsapp_number_limit IS NULL;

ALTER TABLE subscription_plans
  ALTER COLUMN whatsapp_number_limit SET DEFAULT 1,
  ALTER COLUMN whatsapp_number_limit SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'subscription_plans_whatsapp_number_limit_check'
      AND conrelid = 'subscription_plans'::regclass
  ) THEN
    ALTER TABLE subscription_plans
      ADD CONSTRAINT subscription_plans_whatsapp_number_limit_check
      CHECK (whatsapp_number_limit > 0);
  END IF;
END $$;

ALTER TABLE whatsapp_config
  DROP CONSTRAINT IF EXISTS whatsapp_config_account_id_key;

CREATE INDEX IF NOT EXISTS idx_whatsapp_config_account_created
  ON whatsapp_config(account_id, created_at);

ALTER TABLE conversations
  ADD COLUMN IF NOT EXISTS whatsapp_phone_number_id TEXT;

ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS display_phone_number TEXT;

CREATE OR REPLACE FUNCTION enforce_whatsapp_config_plan_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  plan_limit INTEGER;
  current_count INTEGER;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.account_id IS NOT DISTINCT FROM OLD.account_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT COALESCE(p.whatsapp_number_limit, 1)
  INTO plan_limit
  FROM accounts a
  LEFT JOIN subscription_plans p ON p.id = a.current_plan_id
  WHERE a.id = NEW.account_id
  FOR UPDATE OF a;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'WhatsApp configuration account not found'
      USING ERRCODE = '23503';
  END IF;

  SELECT COUNT(*)::INTEGER
  INTO current_count
  FROM whatsapp_config
  WHERE account_id = NEW.account_id;

  IF current_count >= plan_limit THEN
    RAISE EXCEPTION 'WhatsApp connection limit reached (% of %)', current_count, plan_limit
      USING ERRCODE = '23514',
            CONSTRAINT = 'whatsapp_config_plan_number_limit';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS whatsapp_config_plan_limit ON whatsapp_config;
CREATE TRIGGER whatsapp_config_plan_limit
  BEFORE INSERT OR UPDATE OF account_id ON whatsapp_config
  FOR EACH ROW
  EXECUTE FUNCTION enforce_whatsapp_config_plan_limit();
