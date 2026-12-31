-- Add language selection ('en' | 'bn') for public brand websites.

ALTER TABLE account_websites
  ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en'
  CHECK (language IN ('en', 'bn'));
