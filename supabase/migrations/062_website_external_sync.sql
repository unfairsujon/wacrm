-- Support linking an existing external website for redirect + AI knowledge base sync.

ALTER TABLE account_websites
  ADD COLUMN IF NOT EXISTS external_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS redirect_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS synced_knowledge_doc_id UUID;
