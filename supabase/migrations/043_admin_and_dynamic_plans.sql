-- ============================================================
-- 043_admin_and_dynamic_plans.sql
--
-- Adds dynamic subscription plans with message limits, trial extension to 7 days,
-- account ban/pause/status flags, message quota tracking, and admin session keys.
-- ============================================================

-- 1. ACCOUNT FLAGS & USAGE QUOTA
ALTER TABLE accounts
  ALTER COLUMN trial_ends_at SET DEFAULT (NOW() + INTERVAL '7 days'),
  ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_paused BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS message_quota_limit INTEGER NOT NULL DEFAULT 5000,
  ADD COLUMN IF NOT EXISTS messages_used_this_period INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS current_plan_name TEXT DEFAULT 'Standard (5k msgs)';

-- 2. DYNAMIC SUBSCRIPTION PLANS TABLE
CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  price_bdt INTEGER NOT NULL CHECK (price_bdt >= 0),
  message_limit INTEGER NOT NULL CHECK (message_limit > 0),
  days INTEGER NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default plans
INSERT INTO subscription_plans (name, price_bdt, message_limit, days, is_active)
VALUES
  ('Basic Plan', 500, 5000, 30, TRUE),
  ('Standard Plan', 1000, 20000, 30, TRUE),
  ('Enterprise Plan', 5000, 100000, 30, TRUE)
ON CONFLICT DO NOTHING;

-- 3. ADMIN SETTINGS TABLE
CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
