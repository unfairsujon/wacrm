-- ============================================================
-- 042: Anti-ban settings + opt-out tracking + product purchases.
-- ============================================================
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS anti_ban_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS anti_ban_min_delay_ms integer NOT NULL DEFAULT 1200,
  ADD COLUMN IF NOT EXISTS anti_ban_max_delay_ms integer NOT NULL DEFAULT 3500,
  ADD COLUMN IF NOT EXISTS anti_ban_daily_limit integer NOT NULL DEFAULT 250;

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS opted_out boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS opted_out_at timestamptz;

-- Products catalogue + which contact bought which product. Each product
-- can auto-apply a tag (tag_name) to the customer on purchase.
CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  sku text,
  tag_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, name)
);

CREATE TABLE IF NOT EXISTS contact_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  note text
);
CREATE INDEX IF NOT EXISTS contact_purchases_contact_idx ON contact_purchases(contact_id);
CREATE INDEX IF NOT EXISTS contact_purchases_product_idx ON contact_purchases(product_id);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS products_select ON products;
DROP POLICY IF EXISTS products_write ON products;
CREATE POLICY products_select ON products FOR SELECT USING (is_account_member(account_id));
CREATE POLICY products_write ON products FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));

DROP POLICY IF EXISTS contact_purchases_select ON contact_purchases;
DROP POLICY IF EXISTS contact_purchases_write ON contact_purchases;
CREATE POLICY contact_purchases_select ON contact_purchases FOR SELECT USING (is_account_member(account_id));
CREATE POLICY contact_purchases_write ON contact_purchases FOR ALL
  USING (is_account_member(account_id, 'agent'))
  WITH CHECK (is_account_member(account_id, 'agent'));
