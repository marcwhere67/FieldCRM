-- ============================================================
-- Third-party / insurer billing — TAC (Victoria)   2026-12-05   (SPEC §9)
-- ============================================================
-- Some work is delivered to a CLIENT but paid by an INSURER. TAC is the first.
-- The rule (SPEC §9): a TAC invoice is a normal invoice with a different
-- bill-to, never a parallel invoice entity.
--
--   * invoices.contact_id stays the CLIENT, so job linkage, history and
--     lifetime value keep working unchanged.
--   * TAC is never stored as a contact. The payer identity (TAC, GPO Box 2751,
--     Melbourne VIC 3001) is a constant rendered by the PDF template.
--   * invoices.is_tac defaults false, so every existing invoice and every
--     non-TAC code path is untouched by this migration.
--
-- Additive and reversible. No backfill. Rollback at the bottom.
-- ============================================================


-- ------------------------------------------------------------
-- 1. Provider details  (TAC: "Provider name / type / Medicare stem")
-- ------------------------------------------------------------
-- Provider is always the business (decided 2026-12-05), not the individual
-- worker, so these live on the org and are set once in Settings. Business
-- name, ABN, address and bank details already exist on organisations and are
-- reused as-is for TAC's "your business details" and bank blocks.
ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS provider_name          text,
  ADD COLUMN IF NOT EXISTS provider_type          text,
  ADD COLUMN IF NOT EXISTS provider_medicare_stem text;


-- ------------------------------------------------------------
-- 2. Client TAC details  (TAC: "Client details")
-- ------------------------------------------------------------
-- Entered once per client, not retyped per invoice. Client name and address
-- already exist on contacts. date_of_birth is deliberately generic (not
-- tac_date_of_birth): it is a property of the person, not of the claim, and a
-- second insurer would reuse it.
ALTER TABLE contacts
  ADD COLUMN IF NOT EXISTS tac_claim_number     text,
  ADD COLUMN IF NOT EXISTS date_of_birth        date,
  ADD COLUMN IF NOT EXISTS tac_date_of_accident date;

-- Partial: only a minority of contacts are ever TAC clients.
CREATE INDEX IF NOT EXISTS idx_contacts_tac_claim
  ON contacts (org_id, tac_claim_number)
  WHERE tac_claim_number IS NOT NULL;


-- ------------------------------------------------------------
-- 3. Invoice-level TAC flag, PO number and snapshot
-- ------------------------------------------------------------
ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS is_tac              boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tac_purchase_order  text,
  ADD COLUMN IF NOT EXISTS tac_snapshot        jsonb;

-- tac_snapshot holds the client's claim number / DOB / date of accident copied
-- at SEND time. Editing a contact next year must never retrospectively alter
-- an invoice already submitted to TAC. Written by the send path (Phase 2),
-- null on drafts.
COMMENT ON COLUMN invoices.tac_snapshot IS
  'Client claim_number/date_of_birth/date_of_accident frozen at send time (SPEC §9). Null until sent.';

-- Guard: TAC-only fields cannot be set on a non-TAC invoice. Cheap, and it
-- stops a half-migrated UI writing orphan data that the PDF would ignore.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_tac_fields_require_is_tac') THEN
    ALTER TABLE invoices ADD CONSTRAINT invoices_tac_fields_require_is_tac
      CHECK (is_tac OR (tac_purchase_order IS NULL AND tac_snapshot IS NULL));
  END IF;
END $$;

-- Overdue-reminder support (SPEC §9 "Behaviour"): TAC invoices are excluded
-- from reminder automation, because the client is the injured person and must
-- never be chased for money the insurer owes. The Phase 2 query adds
-- `is_tac = false`; this replaces invoices_overdue_idx (2026-11-27) with the
-- same index carrying that predicate, so the filter stays index-only.
DROP INDEX IF EXISTS invoices_overdue_idx;
CREATE INDEX IF NOT EXISTS invoices_overdue_idx
  ON invoices (org_id, status, due_date)
  WHERE status IN ('sent', 'partial') AND is_tac = false;


-- ------------------------------------------------------------
-- 4. TAC item library
-- ------------------------------------------------------------
-- A tenant-owned library grown through use — NOT an import of the published
-- TAC fee schedule (which would need ongoing maintenance on every TAC rate
-- update). Selecting an item fills a line's description and rate.
--
-- tax_treatment uses the SPEC §3 vocabulary (gst | gst_free | input_taxed)
-- rather than a local boolean, so there is one GST vocabulary in the system.
-- It defaults to gst_free: TAC health/care services are typically GST-free,
-- and the GST column still prints $0.00 because TAC requires the field.
--
-- `rate` is numeric(12,2) dollars to match every other money column in the
-- system today. It is in scope for the P3-12 cents migration along with them.
CREATE TABLE IF NOT EXISTS tac_items (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  code text NOT NULL,                              -- TAC or MBS item number
  description text NOT NULL,                       -- per the TAC fee schedule
  rate numeric(12,2) NOT NULL DEFAULT 0,
  unit text NOT NULL DEFAULT 'hours' CHECK (unit IN ('hours','qty')),
  tax_treatment text NOT NULL DEFAULT 'gst_free'
    CHECK (tax_treatment IN ('gst','gst_free','input_taxed')),
  active boolean NOT NULL DEFAULT true,            -- archive, never delete: old invoices cite the code
  notes text
);

-- One code per org. Codes are reused across invoices, so a duplicate is always
-- a data-entry error.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tac_items_org_code ON tac_items (org_id, code);
CREATE INDEX IF NOT EXISTS idx_tac_items_org_active ON tac_items (org_id, active);

-- Role-aware RLS matching the other money tables (Track A): everyone in the
-- org can read (a technician needs to see codes on an invoice); only
-- managers/admins can change the library, because rates are pricing.
ALTER TABLE tac_items ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tac_items' AND policyname='org members read tac items') THEN
    CREATE POLICY "org members read tac items" ON tac_items
      FOR SELECT USING (org_id = (SELECT auth_user_org_id()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tac_items' AND policyname='managers insert tac items') THEN
    CREATE POLICY "managers insert tac items" ON tac_items
      FOR INSERT WITH CHECK (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tac_items' AND policyname='managers update tac items') THEN
    CREATE POLICY "managers update tac items" ON tac_items
      FOR UPDATE USING (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='tac_items' AND policyname='managers delete tac items') THEN
    CREATE POLICY "managers delete tac items" ON tac_items
      FOR DELETE USING (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
END $$;

-- Keep updated_at fresh (function defined in schema.sql).
DROP TRIGGER IF EXISTS set_updated_at ON tac_items;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON tac_items
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();


-- ------------------------------------------------------------
-- 5. Line items
-- ------------------------------------------------------------
-- invoices.line_items is jsonb, so the three optional TAC keys — tac_code,
-- duration_hours, qty — need no DDL and no backfill. Shape is enforced in
-- src/lib/validation/tac.ts and typed in src/types/database.ts.


-- ============================================================
-- VERIFY
-- ============================================================
-- SELECT column_name FROM information_schema.columns
--   WHERE table_name='invoices' AND column_name LIKE 'tac%' OR column_name='is_tac';
-- SELECT count(*) FROM invoices WHERE is_tac;                 -- expect 0
-- SELECT indexdef FROM pg_indexes WHERE indexname='invoices_overdue_idx';
-- SELECT policyname FROM pg_policies WHERE tablename='tac_items';  -- expect 4


-- ============================================================
-- ROLLBACK
-- ============================================================
-- DROP TRIGGER IF EXISTS set_updated_at ON tac_items;
-- DROP POLICY IF EXISTS "org members read tac items" ON tac_items;
-- DROP POLICY IF EXISTS "managers insert tac items" ON tac_items;
-- DROP POLICY IF EXISTS "managers update tac items" ON tac_items;
-- DROP POLICY IF EXISTS "managers delete tac items" ON tac_items;
-- DROP INDEX IF EXISTS idx_tac_items_org_active;
-- DROP INDEX IF EXISTS idx_tac_items_org_code;
-- DROP TABLE IF EXISTS tac_items;
-- DROP INDEX IF EXISTS invoices_overdue_idx;
-- CREATE INDEX IF NOT EXISTS invoices_overdue_idx
--   ON invoices (org_id, status, due_date) WHERE status IN ('sent', 'partial');
-- ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_tac_fields_require_is_tac;
-- ALTER TABLE invoices DROP COLUMN IF EXISTS tac_snapshot,
--   DROP COLUMN IF EXISTS tac_purchase_order, DROP COLUMN IF EXISTS is_tac;
-- DROP INDEX IF EXISTS idx_contacts_tac_claim;
-- ALTER TABLE contacts DROP COLUMN IF EXISTS tac_date_of_accident,
--   DROP COLUMN IF EXISTS date_of_birth, DROP COLUMN IF EXISTS tac_claim_number;
-- ALTER TABLE organisations DROP COLUMN IF EXISTS provider_medicare_stem,
--   DROP COLUMN IF EXISTS provider_type, DROP COLUMN IF EXISTS provider_name;
