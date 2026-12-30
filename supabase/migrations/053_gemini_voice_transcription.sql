ALTER TABLE public.ai_usage_log
  DROP CONSTRAINT IF EXISTS ai_usage_log_mode_check,
  DROP CONSTRAINT IF EXISTS ai_usage_log_provider_check;

ALTER TABLE public.ai_usage_log
  ADD CONSTRAINT ai_usage_log_mode_check
    CHECK (mode IN ('auto_reply', 'draft', 'transcription')),
  ADD CONSTRAINT ai_usage_log_provider_check
    CHECK (
      provider IN (
        'openai',
        'anthropic',
        'gemini',
        'groq',
        'mistral',
        'deepseek',
        'xai',
        'openrouter',
        'together',
        'custom'
      )
    );
