-- Airbnb/turnover jobs: flag whether this clean is sandwiched between a same-day
-- checkout and checkin (no buffer time), so the assigned cleaner can see at a
-- glance that there's no slack in the schedule. Only meaningful when
-- clean_type = 'airbnb', but left unconstrained (no CHECK tying it to
-- clean_type) since a job's clean_type can change after creation.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS is_back_to_back boolean NOT NULL DEFAULT false;

-- service_agreements never carried clean_type at all (the quick-schedule
-- "Service" dropdown only applied it to one-off jobs) — add it alongside
-- is_back_to_back so a recurring Airbnb agreement actually tags its
-- generated jobs as airbnb turnovers, which is what the back-to-back flag
-- is keyed off downstream (jobs.clean_type = 'airbnb').
ALTER TABLE service_agreements
  ADD COLUMN IF NOT EXISTS clean_type text,
  ADD COLUMN IF NOT EXISTS is_back_to_back boolean NOT NULL DEFAULT false;
