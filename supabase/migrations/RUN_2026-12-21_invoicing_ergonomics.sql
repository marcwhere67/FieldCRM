-- ============================================================
-- RUN THIS FIRST — read-only pre-check (changes nothing)
-- ============================================================
-- bad_invoice_lines / bad_quote_lines MUST be 0: a line_items element that
-- isn't a JSON object would abort the backfill below.
-- contact_cols must be 3, has_auth_is_manager and has_touch_fn must be 1.
-- already_exists = 1 means the migration has run before (safe to re-run).
select
  (select count(*) from invoices) as invoices,
  (select count(*) from quotes)   as quotes,
  (select count(*) from invoices i, jsonb_array_elements(i.line_items) l
     where jsonb_typeof(l) <> 'object') as bad_invoice_lines,
  (select count(*) from quotes q, jsonb_array_elements(q.line_items) l
     where jsonb_typeof(l) <> 'object') as bad_quote_lines,
  (select count(*) from information_schema.columns
     where table_name = 'contacts'
       and column_name in ('turnover_rate','turnover_description','tac_claim_number')) as contact_cols,
  (select count(*) from information_schema.tables
     where table_name = 'contact_billing_defaults') as already_exists,
  (select count(*) from pg_proc where proname = 'auth_is_manager')  as has_auth_is_manager,
  (select count(*) from pg_proc where proname = 'update_updated_at') as has_touch_fn;

-- ============================================================
-- THEN THIS — the migration, in one transaction.
-- Clear the editor, paste from BEGIN to COMMIT, Run. If any statement fails,
-- the whole thing rolls back and the database is untouched.
-- ============================================================
BEGIN;

-- ============================================================
-- Invoicing ergonomics   2026-12-21   (SPEC §10)
-- ============================================================
-- Five changes, all additive and reversible. Rollback at the bottom.
--
--   A. contact_billing_defaults — saved billing lines per client, so a regular
--      client's clean type, price and TAC item number are not re-keyed on every
--      invoice. A SAVED DEFAULT, deliberately not a guess from the last
--      invoice: a one-off job must never silently reappear priced as the
--      standing arrangement.
--   B. line_items gains `item` (short, bold on the document) with `description`
--      demoted to the optional detail line. jsonb, so DDL-free — but the
--      existing rows ARE backfilled here, because every renderer now prints
--      `item` and an unmigrated line would print a blank title.
--   D. Draft deletion needs no DDL: invoices already carry an org-scoped
--      DELETE policy (schema.sql), and jobs.invoice_id is nulled by the route.
--
-- C (hours field follows tac_items.unit) and E (mobile layout) are UI-only.
-- ============================================================


-- ------------------------------------------------------------
-- A. Per-contact billing defaults
-- ------------------------------------------------------------
-- One row per contact, every column nullable/defaulted: a contact with no row
-- behaves exactly as it does today. Read at invoice CREATION only — saving a
-- default never reaches back into an invoice that already exists.
--
-- `lines` is the same jsonb line shape the editor uses (item, description,
-- quantity, unit_price, tax_rate, and for TAC tac_code), so the defaults can be
-- dropped straight into the grid with no translation layer to drift.
CREATE TABLE IF NOT EXISTS contact_billing_defaults (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  org_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  contact_id uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  -- Pre-ticks "Bill to TAC" on a new or converted invoice for this client.
  -- This is what stops a TAC client's converted job defaulting to an email
  -- addressed to the injured person (SPEC §9 party model, §10 A).
  is_tac_default boolean NOT NULL DEFAULT false,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb
);

-- One set of defaults per contact; a second row is always a bug.
CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_billing_defaults_contact
  ON contact_billing_defaults (contact_id);

COMMENT ON COLUMN contact_billing_defaults.lines IS
  'Default invoice lines for this client (SPEC §10 A). Same shape as invoices.line_items. Read at invoice creation only.';

-- Role-aware RLS matching the other money tables: everyone in the org reads,
-- only managers/admins write, because these rows carry prices.
ALTER TABLE contact_billing_defaults ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='contact_billing_defaults' AND policyname='org members read billing defaults') THEN
    CREATE POLICY "org members read billing defaults" ON contact_billing_defaults
      FOR SELECT USING (org_id = (SELECT auth_user_org_id()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='contact_billing_defaults' AND policyname='managers insert billing defaults') THEN
    CREATE POLICY "managers insert billing defaults" ON contact_billing_defaults
      FOR INSERT WITH CHECK (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='contact_billing_defaults' AND policyname='managers update billing defaults') THEN
    CREATE POLICY "managers update billing defaults" ON contact_billing_defaults
      FOR UPDATE USING (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='contact_billing_defaults' AND policyname='managers delete billing defaults') THEN
    CREATE POLICY "managers delete billing defaults" ON contact_billing_defaults
      FOR DELETE USING (org_id = (SELECT auth_user_org_id()) AND (SELECT auth_is_manager()));
  END IF;
END $$;

DROP TRIGGER IF EXISTS set_updated_at ON contact_billing_defaults;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON contact_billing_defaults
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();


-- ------------------------------------------------------------
-- A2. Seed defaults from the turnover fields already being remembered
-- ------------------------------------------------------------
-- log-clean already remembers contacts.turnover_rate / turnover_description
-- per client. Those are billing defaults by another name, so they become the
-- first row rather than a second, competing memory. The columns stay where
-- they are (log-clean still writes them); this is a one-time seed.
INSERT INTO contact_billing_defaults (org_id, contact_id, is_tac_default, lines)
SELECT c.org_id, c.id, false,
       jsonb_build_array(jsonb_build_object(
         'item',        COALESCE(NULLIF(trim(c.turnover_description), ''), 'Airbnb turnover clean'),
         'description', '',
         'quantity',    1,
         'unit_price',  c.turnover_rate,
         'tax_rate',    0
       ))
FROM contacts c
WHERE c.turnover_rate IS NOT NULL
  AND c.turnover_rate > 0
ON CONFLICT (contact_id) DO NOTHING;

-- A TAC client is one with a claim number on file. Pre-ticking bill-to for
-- them is the whole point of (G): the invoice must not default to the client.
INSERT INTO contact_billing_defaults (org_id, contact_id, is_tac_default, lines)
SELECT c.org_id, c.id, true, '[]'::jsonb
FROM contacts c
WHERE c.tac_claim_number IS NOT NULL
  AND trim(c.tac_claim_number) <> ''
ON CONFLICT (contact_id) DO UPDATE SET is_tac_default = true;


-- ------------------------------------------------------------
-- B. Backfill line_items.item on quotes and invoices
-- ------------------------------------------------------------
-- Split rule (SPEC §10 B): the first line break, else the first sentence,
-- becomes the item; the remainder becomes the detail. A short one-line
-- description becomes the item with no detail at all — which is the common
-- case, and the reason this reads as a cleanup rather than a reshuffle.
--
-- Idempotent: a line that already has a non-empty `item` is left alone.
CREATE OR REPLACE FUNCTION split_line_item_title(p_line jsonb)
RETURNS jsonb AS $$
DECLARE
  v_desc  text := COALESCE(p_line->>'description', '');
  v_item  text;
  v_rest  text;
  v_break int;
BEGIN
  IF COALESCE(trim(p_line->>'item'), '') <> '' THEN
    RETURN p_line;
  END IF;

  -- Prefer an explicit line break.
  v_break := position(E'\n' IN v_desc);
  IF v_break > 0 THEN
    v_item := trim(substring(v_desc FROM 1 FOR v_break - 1));
    v_rest := trim(substring(v_desc FROM v_break + 1));
  ELSIF length(v_desc) > 60 AND position('. ' IN v_desc) > 0 THEN
    -- Long single-paragraph description: first sentence is the title.
    v_break := position('. ' IN v_desc);
    v_item := trim(substring(v_desc FROM 1 FOR v_break));
    v_rest := trim(substring(v_desc FROM v_break + 2));
  ELSE
    v_item := trim(v_desc);
    v_rest := '';
  END IF;

  RETURN p_line || jsonb_build_object('item', v_item, 'description', v_rest);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

UPDATE invoices SET line_items = (
  SELECT COALESCE(jsonb_agg(split_line_item_title(l) ORDER BY ord), '[]'::jsonb)
  FROM jsonb_array_elements(line_items) WITH ORDINALITY AS t(l, ord)
)
WHERE jsonb_typeof(line_items) = 'array' AND jsonb_array_length(line_items) > 0;

UPDATE quotes SET line_items = (
  SELECT COALESCE(jsonb_agg(split_line_item_title(l) ORDER BY ord), '[]'::jsonb)
  FROM jsonb_array_elements(line_items) WITH ORDINALITY AS t(l, ord)
)
WHERE jsonb_typeof(line_items) = 'array' AND jsonb_array_length(line_items) > 0;



COMMIT;

-- ============================================================
-- FINALLY — verify (read-only). Expected results in the comments.
-- ============================================================
select count(*) as policies_expect_4
  from pg_policies where tablename = 'contact_billing_defaults';

select count(*) as contacts_with_defaults,
       count(*) filter (where is_tac_default) as flagged_as_tac_clients
  from contact_billing_defaults;

-- Expect 0: every stored line now carries a title.
select count(*) as untitled_invoice_lines
  from invoices i, jsonb_array_elements(i.line_items) l
  where coalesce(trim(l->>'item'), '') = ''
    and coalesce(trim(l->>'description'), '') <> '';

select count(*) as untitled_quote_lines
  from quotes q, jsonb_array_elements(q.line_items) l
  where coalesce(trim(l->>'item'), '') = ''
    and coalesce(trim(l->>'description'), '') <> '';
