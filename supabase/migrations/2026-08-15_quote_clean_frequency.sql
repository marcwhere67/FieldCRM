-- ============================================================
-- Add clean_frequency to quotes → how often the clean recurs
-- ============================================================
-- Non-destructive. Nullable: NULL = unspecified (treated as one-off).
-- Allowed values: 'oneoff' | 'weekly' | 'fortnightly' | 'monthly'
-- (mirrors the quote calculator's frequency options).
-- Display-only: shown on the quote PDF + approval page when not one-off.
-- Does NOT create a service_agreement — recurring generation stays manual.

ALTER TABLE quotes
  ADD COLUMN IF NOT EXISTS clean_frequency text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quotes_clean_frequency_check'
  ) THEN
    ALTER TABLE quotes
      ADD CONSTRAINT quotes_clean_frequency_check
      CHECK (clean_frequency IS NULL OR clean_frequency IN ('oneoff','weekly','fortnightly','monthly'));
  END IF;
END $$;

-- ------------------------------------------------------------
-- ROLLBACK (only if you need to undo):
-- ALTER TABLE quotes DROP CONSTRAINT IF EXISTS quotes_clean_frequency_check;
-- ALTER TABLE quotes DROP COLUMN IF EXISTS clean_frequency;
-- ------------------------------------------------------------
