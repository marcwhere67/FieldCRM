-- Add 'builders' as a 5th job clean type (calendar colour-coding + the
-- Cleaning Procedure/checklist system) — jobs + cleaning_procedures only.
-- Deliberately NOT added to quotes.clean_type: that drives the client-facing
-- Scope of Work PDF wording (src/lib/scope-of-work.ts), and a Builders Clean
-- needs its own scope language written by the business first, same caution
-- as end_of_lease (see 2026-08-02_end_of_lease_clean_type.sql). This migration
-- only unlocks tagging/colouring a JOB as a builders clean — no scope wording,
-- no seeded checklist. Add those later via Admin -> Procedures once defined.
--
-- Also adds 'quote_visit' as a job clean_type (jobs.clean_type ONLY, not
-- cleaning_procedures — a quote visit is an inspection, not a clean, so no
-- checklist applies). Booking a site visit for a brand-new enquiry — before
-- any quote exists — just creates a job with clean_type='quote_visit': same
-- mechanism as any other job (contact, date/time, calendar colour, 24h
-- reminder), it just isn't cleaning work. See quick-schedule-modal.tsx.

ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_clean_type_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_clean_type_check
  CHECK (clean_type IS NULL OR clean_type IN ('regular','deep','airbnb','end_of_lease','builders','quote_visit'));

DO $$
DECLARE
  con record;
BEGIN
  FOR con IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'cleaning_procedures'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%clean_type%'
  LOOP
    EXECUTE format('ALTER TABLE cleaning_procedures DROP CONSTRAINT %I', con.conname);
  END LOOP;

  ALTER TABLE cleaning_procedures ADD CONSTRAINT cleaning_procedures_clean_type_check
    CHECK (clean_type IN ('regular','deep','airbnb','end_of_lease','builders'));
END $$;

-- 24-hour-ahead job reminder push notifications: tracks whether the reminder
-- has already fired for a job, so the daily cron (api/cron/tick) can run every
-- day without re-notifying for the same job twice.
ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;

-- ============================================================
-- ROLLBACK (paste to undo)
-- ============================================================
-- ALTER TABLE jobs DROP COLUMN IF EXISTS reminder_sent_at;
-- ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_clean_type_check;
-- ALTER TABLE jobs ADD CONSTRAINT jobs_clean_type_check CHECK (clean_type IS NULL OR clean_type IN ('regular','deep','airbnb','end_of_lease'));
-- (rollback predates the quote_visit addition — same statement handles both)
-- ALTER TABLE cleaning_procedures DROP CONSTRAINT IF EXISTS cleaning_procedures_clean_type_check;
-- ALTER TABLE cleaning_procedures ADD CONSTRAINT cleaning_procedures_clean_type_check CHECK (clean_type IN ('regular','deep','airbnb','end_of_lease'));
