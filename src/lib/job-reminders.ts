// Next-day job reminders, fired from the daily cron tick (api/cron/tick), which
// is scheduled 05:00 UTC = 4pm Melbourne during AEDT. Vercel triggers Hobby
// crons within the hour, so it lands between 4pm and 5pm. When AEST resumes in
// April the same UTC time becomes 3pm — shift vercel.json to "0 6 * * *" then
// to keep it at 4pm.
//
// Run once a day from the cron tick (api/cron/tick)
// rather than its own cron: the Vercel Hobby plan caps cron count + requires
// daily frequency (see the vercel.json cron-consolidation lesson), so a true
// "exactly 24h before" per-job reminder isn't viable without a second,
// more-frequent cron. Instead this fires once each morning for every job
// scheduled "tomorrow" (the next Melbourne calendar day) — a daily heads-up
// rather than a precise T-minus-24h ping, which is the safe tradeoff for the
// hosting plan. reminder_sent_at makes each job's reminder idempotent so a
// re-run of the cron never double-sends.
import type { SupabaseClient } from '@supabase/supabase-js'
import { melbourneDateOnly, formatTime } from '@/lib/format'
import { melbourneToUtcISO } from '@/lib/recurring'
import { notifyJobReminder } from '@/lib/notifications'
import { captureError } from '@/lib/monitor'

export async function sendJobReminders(supabase: SupabaseClient): Promise<{ sent: number }> {
  const tomorrow = melbourneDateOnly(new Date(Date.now() + 86400000))
  const dayAfter = melbourneDateOnly(new Date(Date.now() + 2 * 86400000))
  const startISO = melbourneToUtcISO(tomorrow, '00:00')
  const endISO = melbourneToUtcISO(dayAfter, '00:00')

  const { data: jobs } = await supabase
    .from('jobs')
    .select('id, org_id, title, scheduled_start, contacts!jobs_contact_id_fkey(first_name, last_name)')
    .in('status', ['scheduled', 'in_progress'])
    .is('reminder_sent_at', null)
    .not('scheduled_start', 'is', null)
    .gte('scheduled_start', startISO)
    .lt('scheduled_start', endISO)
    .limit(200)

  if (!jobs || jobs.length === 0) return { sent: 0 }

  let sent = 0
  for (const job of jobs) {
    const contact = Array.isArray(job.contacts) ? job.contacts[0] : job.contacts
    try {
      await notifyJobReminder(job.org_id, {
        title: job.title,
        customerName: contact ? `${contact.first_name} ${contact.last_name}` : null,
        jobId: job.id,
        whenLabel: job.scheduled_start ? formatTime(job.scheduled_start) : '',
      })
      await supabase.from('jobs').update({ reminder_sent_at: new Date().toISOString() }).eq('id', job.id)
      sent++
    } catch (err) {
      await captureError(err, { source: 'lib/job-reminders', level: 'warning', orgId: job.org_id, context: { jobId: job.id } })
    }
  }

  return { sent }
}
