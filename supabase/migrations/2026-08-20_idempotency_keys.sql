-- Idempotency keys — exactly-once replay of queued field mutations
-- (offline outbox: AUDIT-vs-SPEC P2-11, and the first slice of P3-15).
--
-- The field PWA queues writes (clock in/out, notes, photos) while offline and
-- drains them on reconnect. A drain can retry, or the app can be killed and
-- resumed mid-sync, so the SAME request may arrive more than once. The client
-- generates one uuid per queued operation and sends it as the `Idempotency-Key`
-- header; the server runs the mutation once and returns the stored response on
-- every replay.
--
-- Lifecycle of a row:
--   1. claim  — inserted with response_json NULL (the unique index is the
--               concurrency gate: a duplicate insert fails 23505 → replay path)
--   2. finalise — updated with status_code + response_json once the handler
--               returns a 2xx/4xx (deterministic outcome worth replaying)
--   3. release — deleted if the handler 5xx'd or threw (transient → allow retry)
-- Rows are short-lived; the cron tick prunes anything older than 24h.
create table if not exists idempotency_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  key text not null,
  route text not null,
  status_code int,
  response_json jsonb,
  created_at timestamptz not null default now()
);

-- The concurrency gate + the replay lookup key.
create unique index if not exists idempotency_keys_org_key_uidx
  on idempotency_keys (org_id, key);
-- Supports the 24h prune.
create index if not exists idempotency_keys_created_at_idx
  on idempotency_keys (created_at);

alter table idempotency_keys enable row level security;

-- Tenant isolation: a member may only ever see/claim keys for their own org.
-- Bookkeeping is done with the caller's authed client, so `for all` (not just
-- select) is required — insert/update/delete all pass through this policy.
drop policy if exists org_access on idempotency_keys;
create policy org_access on idempotency_keys for all
  using (org_id = auth_user_org_id())
  with check (org_id = auth_user_org_id());
