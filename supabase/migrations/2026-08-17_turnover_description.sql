-- Remember the turnover line DESCRIPTION per client (not just the rate)
--
-- Regular / Airbnb cleans bill the same scope of work every time — the same
-- line description AND the same amount. 2026-08-10_turnover_rate.sql already
-- remembers the rate on the contact; this remembers the description too, so the
-- Log Clean modal pre-fills the exact line and the invoice can go out in one
-- click without retyping the scope.
--
-- Non-destructive: nullable column, existing rows untouched (null = fall back to
-- the default "Airbnb turnover clean" wording).

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS turnover_description text;

COMMENT ON COLUMN contacts.turnover_description IS
  'Saved invoice line description for this client''s recurring/turnover cleans. Null = use the default wording.';

-- Rollback
-- ALTER TABLE contacts DROP COLUMN IF EXISTS turnover_description;
