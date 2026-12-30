-- One-click brand website per account, gated publicly by subscription status.

CREATE TABLE IF NOT EXISTS account_websites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  brand_name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('online_business', 'services', 'product_shop')),
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT 'emerald' CHECK (accent_color IN ('emerald', 'cobalt', 'violet', 'amber', 'rose')),
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE account_websites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON account_websites FROM anon, authenticated;
GRANT ALL ON account_websites TO service_role;
