ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS current_plan_id UUID REFERENCES subscription_plans(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS feature_overrides JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD COLUMN IF NOT EXISTS plan_assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS plan_assigned_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS feature_keys TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

CREATE INDEX IF NOT EXISTS idx_accounts_current_plan
  ON accounts(current_plan_id);

UPDATE accounts a
SET current_plan_id = p.id
FROM subscription_plans p
WHERE a.current_plan_id IS NULL
  AND lower(coalesce(a.current_plan_name, '')) LIKE p.slug || '%';

UPDATE subscription_plans SET feature_keys = ARRAY['shared_inbox','contacts']
WHERE slug = 'basic';

UPDATE subscription_plans SET feature_keys = ARRAY[
  'shared_inbox','contacts','pipelines','broadcasts','automations'
] WHERE slug = 'standard';

UPDATE subscription_plans SET feature_keys = ARRAY[
  'shared_inbox','contacts','pipelines','broadcasts','automations',
  'flows','ai','analytics','api','team','priority_support'
] WHERE slug = 'premium';

UPDATE subscription_plans SET feature_keys = ARRAY[
  'shared_inbox','contacts','pipelines','broadcasts','automations',
  'flows','ai','analytics','api','team','integrations','priority_support'
] WHERE slug = 'ultra';
