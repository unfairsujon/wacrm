-- ============================================================
-- 041: Multi-provider AI agents (Gemini, Groq, Mistral, DeepSeek, xAI,
-- OpenRouter, Together, custom OpenAI-compatible endpoint).
-- Relaxes the provider CHECK and adds an optional base_url used only
-- by provider = 'custom'.
-- ============================================================
ALTER TABLE ai_configs DROP CONSTRAINT IF EXISTS ai_configs_provider_check;
ALTER TABLE ai_configs
  ADD CONSTRAINT ai_configs_provider_check CHECK (provider IN (
    'openai','anthropic','gemini','groq','mistral','deepseek','xai',
    'openrouter','together','custom'
  ));
ALTER TABLE ai_configs ADD COLUMN IF NOT EXISTS base_url text;
