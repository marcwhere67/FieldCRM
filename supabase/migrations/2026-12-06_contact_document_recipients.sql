-- ============================================================
-- Per-document-type recipients on a contact   2026-12-06
-- ============================================================
-- Builders routinely want quotes going to one person (site manager,
-- estimator) and invoices to another (accounts payable). Until now a contact
-- had a single `email`, so one of the two was always wrong and had to be
-- re-typed into the CC box on every send.
--
-- Three nullable overrides. All fall back to contacts.email when blank, so
-- every existing contact behaves exactly as it does today and no backfill is
-- needed. Deliberately NOT a contact_recipients table: that is the right shape
-- once a builder needs several named people with roles, and this is the
-- cheapest thing that fixes the actual problem. Revisit when someone asks for
-- the third recipient.
-- ============================================================

ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS quote_email   text,
  ADD COLUMN IF NOT EXISTS invoice_email text,
  ADD COLUMN IF NOT EXISTS cc_email      text;

COMMENT ON COLUMN contacts.quote_email IS
  'Where quotes go for this contact. Null = use contacts.email.';
COMMENT ON COLUMN contacts.invoice_email IS
  'Where invoices and receipts go. Null = use contacts.email.';
COMMENT ON COLUMN contacts.cc_email IS
  'Always CC''d on this contact''s documents. Comma-separated. Null = none.';

-- VERIFY
-- select column_name from information_schema.columns
--   where table_name='contacts' and column_name in ('quote_email','invoice_email','cc_email');

-- ROLLBACK
-- ALTER TABLE contacts
--   DROP COLUMN IF EXISTS cc_email,
--   DROP COLUMN IF EXISTS invoice_email,
--   DROP COLUMN IF EXISTS quote_email;
