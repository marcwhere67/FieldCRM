-- Web Push subscriptions — one row per device/browser that opted in to push
-- notifications (new-lead alerts). Written client-side via /api/push/subscribe
-- (keyed to the signed-in user's profile id, per critical pattern #7), read
-- server-side by the service client when a lead lands to fan out notifications.
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organisations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists push_subscriptions_org_id_idx on push_subscriptions (org_id);
create index if not exists push_subscriptions_user_id_idx on push_subscriptions (user_id);

alter table push_subscriptions enable row level security;

-- A user manages only their own device subscriptions. The server sender uses the
-- service client (bypasses RLS) to read every subscription in the org.
drop policy if exists own_push_subscriptions on push_subscriptions;
create policy own_push_subscriptions on push_subscriptions
  for all
  using (user_id = auth_user_id())
  with check (user_id = auth_user_id() and org_id = auth_user_org_id());
