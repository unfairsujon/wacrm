-- Store guided AI behavior questionnaire answers per account.
ALTER TABLE ai_configs
  ADD COLUMN IF NOT EXISTS business_profile jsonb NOT NULL DEFAULT '{}'::jsonb;
