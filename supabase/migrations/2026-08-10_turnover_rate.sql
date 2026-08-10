-- Airbnb / ad-hoc turnover billing
--
-- Salt Air's Airbnb clients are billed per clean at a flat rate, but the cleans
-- happen on guest checkout — there is no fixed cadence, so Service Agreements
-- (which exist to generate jobs on a schedule) can't express them.
--
-- Two additions:
--   contacts.turnover_rate  — the client's flat per-clean price, remembered so
--                             it doesn't have to be retyped for every turnover.
--   jobs.auto_invoice       — marks a job as "invoice + email me automatically
--                             on completion". Previously that behaviour was
--                             hard-wired to jobs with a service_agreement_id,
--                             which ad-hoc cleans never have.
--
-- Non-destructive: both columns are nullable / defaulted, existing rows are
-- untouched, and jobs.auto_invoice defaults false so no existing job changes
-- behaviour.

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS turnover_rate numeric(12,2);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS auto_invoice boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN contacts.turnover_rate IS
  'Flat per-clean price for ad-hoc turnover work (Airbnb). Null = not a flat-rate client.';
COMMENT ON COLUMN jobs.auto_invoice IS
  'When true, completing this job creates and emails its invoice automatically.';

-- Rollback
-- ALTER TABLE contacts DROP COLUMN IF EXISTS turnover_rate;
-- ALTER TABLE jobs DROP COLUMN IF EXISTS auto_invoice;
