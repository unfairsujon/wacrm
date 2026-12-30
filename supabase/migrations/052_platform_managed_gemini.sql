-- Premium and Ultra use a server-side Gemini key rather than an account key.
-- Keep api_key nullable so managed AI preferences can be stored without
-- persisting a shared platform credential in each account row.
ALTER TABLE public.ai_configs
  ALTER COLUMN api_key DROP NOT NULL;

COMMENT ON COLUMN public.ai_configs.api_key IS
  'AES-256-GCM-encrypted per-account provider key; NULL for platform-managed Gemini.';
