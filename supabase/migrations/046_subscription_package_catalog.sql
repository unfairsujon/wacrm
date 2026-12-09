ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS slug TEXT,
  ADD COLUMN IF NOT EXISTS features TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscription_plans_slug
  ON subscription_plans(slug)
  WHERE slug IS NOT NULL;

UPDATE subscription_plans SET slug = 'basic', features = ARRAY[
  'Shared inbox',
  'Contacts and tags',
  'Basic WhatsApp messaging'
] WHERE lower(name) LIKE 'basic%';

UPDATE subscription_plans SET slug = 'standard', features = ARRAY[
  'Everything in Basic',
  'Broadcast campaigns',
  'Sales pipelines',
  'Automations'
] WHERE lower(name) LIKE 'standard%';

UPDATE subscription_plans
SET name='Basic', slug='basic', price_bdt=500, message_limit=5000, days=30, is_active=TRUE,
    features=ARRAY['Shared inbox','Contacts and tags','Basic WhatsApp messaging'], sort_order=1
WHERE slug='basic';

INSERT INTO subscription_plans (name, slug, price_bdt, message_limit, days, is_active, features, sort_order)
SELECT 'Basic','basic',500,5000,30,TRUE,
       ARRAY['Shared inbox','Contacts and tags','Basic WhatsApp messaging'],1
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE slug='basic');

UPDATE subscription_plans
SET name='Standard', slug='standard', price_bdt=1000, message_limit=20000, days=30, is_active=TRUE,
    features=ARRAY['Everything in Basic','Broadcast campaigns','Sales pipelines','Automations'], sort_order=2
WHERE slug='standard';

INSERT INTO subscription_plans (name, slug, price_bdt, message_limit, days, is_active, features, sort_order)
SELECT 'Standard','standard',1000,20000,30,TRUE,
       ARRAY['Everything in Basic','Broadcast campaigns','Sales pipelines','Automations'],2
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE slug='standard');

INSERT INTO subscription_plans (name, slug, price_bdt, message_limit, days, is_active, features, sort_order)
SELECT 'Premium','premium',2500,50000,30,TRUE,
       ARRAY['Everything in Standard','AI replies','Advanced reports','Priority support'],3
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE slug='premium');

INSERT INTO subscription_plans (name, slug, price_bdt, message_limit, days, is_active, features, sort_order)
SELECT 'Ultra','ultra',5000,100000,30,TRUE,
       ARRAY['Everything in Premium','Unlimited team seats','Custom integrations','Dedicated support'],4
WHERE NOT EXISTS (SELECT 1 FROM subscription_plans WHERE slug='ultra');

UPDATE subscription_plans
SET is_active = FALSE
WHERE slug IS NULL OR slug NOT IN ('basic','standard','premium','ultra');

ALTER TABLE payment_submissions
  ADD COLUMN IF NOT EXISTS plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'BDT';

INSERT INTO platform_settings (key, value)
VALUES
  ('payment_receive_number', '01745479863'),
  ('payment_methods', 'bkash,nagad'),
  ('currency', 'BDT')
ON CONFLICT (key) DO NOTHING;
