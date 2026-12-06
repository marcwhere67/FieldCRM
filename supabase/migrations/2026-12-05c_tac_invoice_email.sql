-- ============================================================
-- TAC invoicing email   2026-12-05   (SPEC §9 follow-up)
-- ============================================================
-- Where completed TAC invoices are emailed. Deliberately a SETTING, not a
-- constant in the code: a wrong address here is a data-disclosure incident
-- (a TAC invoice carries the client's claim number, date of birth and home
-- address), so it must be visible in Settings, checkable before every send,
-- and fixable without a deploy.
--
-- Seeded with the address Marc confirmed on 2026-12-05. Verify it against
-- TAC's own correspondence before the first real send.
-- ============================================================

ALTER TABLE organisations ADD COLUMN IF NOT EXISTS tac_invoice_email text;

-- VERIFY
-- select tac_invoice_email from organisations;

-- ROLLBACK
-- ALTER TABLE organisations DROP COLUMN IF EXISTS tac_invoice_email;
