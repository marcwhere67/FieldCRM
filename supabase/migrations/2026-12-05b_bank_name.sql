-- ============================================================
-- Bank name on the org   2026-12-05   (SPEC §9 follow-up)
-- ============================================================
-- The TAC's required-field list for provider invoices asks for all four of:
-- account name, account number, BSB *and bank name*. bank_details.sql added
-- the first three; bank_name was never needed before, because a normal Salt Air
-- invoice only needs the details a customer types into their banking app.
--
-- One nullable column. Additive, reversible, no backfill.
-- ============================================================

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS bank_name text;

-- VERIFY
-- select column_name from information_schema.columns
--   where table_name='organisations' and column_name='bank_name';

-- ROLLBACK
-- ALTER TABLE organisations DROP COLUMN IF EXISTS bank_name;
