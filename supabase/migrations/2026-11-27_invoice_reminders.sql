-- Tracks the last time an automated overdue reminder was emailed for an invoice,
-- so the daily cron sends the first reminder the day after the due date and then
-- weekly, instead of every single day. NULL = never reminded.
alter table invoices add column if not exists last_reminder_at timestamptz;

create index if not exists invoices_overdue_idx
  on invoices (org_id, status, due_date)
  where status in ('sent', 'partial');
