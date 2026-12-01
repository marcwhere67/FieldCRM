-- One-time DATA backfill (not a schema change): the colour-coding feature
-- (clean_type -> calendar colour) only affects jobs created AFTER it shipped
-- via Quick Schedule/New Job, which set clean_type directly. The ~370 jobs
-- that already existed never had clean_type populated, so almost the entire
-- calendar still renders in the neutral "Unspecified" grey. This infers it
-- for existing jobs from two sources, in order:
--
--   1. The job's own title, which in practice almost always names the
--      service (e.g. "Airbnb Turnover - 2 bed, 1 bath", "Regular Clean —
--      Liz Glab", "Office Deep Clean", "Builders Clean"). Verified against
--      live data before writing this: ~53 airbnb, ~2 deep, 1 builders,
--      0 end_of_lease matches by keyword, plus a good number of "regular".
--   2. For jobs with a generic title ("Job from Q-0311") that don't match
--      any keyword, fall back to the clean_type already recorded on the
--      quote they were converted from (jobs.quote_id -> quotes.clean_type).
--      Confirmed ~6 jobs match this "Job from Q-" pattern.
--
-- Entirely additive and safe to re-run: every statement is guarded by
-- `clean_type IS NULL`, so it only ever fills in a blank — it never
-- overwrites a clean_type a job already has (e.g. anything set via the new
-- Quick Schedule flow already has the right value and is left untouched).
-- Whatever doesn't match any rule just stays NULL (grey) — that's correct,
-- not a bug, for a job whose service type genuinely can't be inferred.

-- 1a. Title keyword matches, most-specific first so an unlikely title
-- containing more than one keyword resolves to the first (most specific) one.
UPDATE jobs SET clean_type = 'end_of_lease' WHERE clean_type IS NULL AND title ILIKE '%end of lease%';
UPDATE jobs SET clean_type = 'airbnb'       WHERE clean_type IS NULL AND (title ILIKE '%airbnb%' OR title ILIKE '%turnover%');
UPDATE jobs SET clean_type = 'builders'     WHERE clean_type IS NULL AND title ILIKE '%builders%';
UPDATE jobs SET clean_type = 'deep'         WHERE clean_type IS NULL AND title ILIKE '%deep%';
UPDATE jobs SET clean_type = 'regular'      WHERE clean_type IS NULL AND title ILIKE '%regular%';

-- 1b. Fallback for generic "Job from Q-xxxx" titles: inherit the clean_type
-- already recorded on the quote it was converted from, if any.
UPDATE jobs j SET clean_type = q.clean_type
FROM quotes q
WHERE j.quote_id = q.id AND j.clean_type IS NULL AND q.clean_type IS NOT NULL;
