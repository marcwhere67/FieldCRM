import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { drainAutomationQueue } from '@/lib/automation-engine'
import { generateRecurringJobs } from '@/lib/recurring'
import { sendOverdueReminders } from '@/lib/overdue-reminders'
import { sendJobReminders } from '@/lib/job-reminders'
import { captureError } from '@/lib/monitor'

const SOURCE = 'api/cron/tick'

// Single consolidated scheduled worker (one cron keeps us within Hobby-plan
// limits). Runs the automation-queue drain AND recurring-job generation.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && cronSecret !== 'placeholder') {
    if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  const supabase = createServiceClient()
  const out: Record<string, unknown> = {}

  try {
    out.automations = await drainAutomationQueue(supabase)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', context: { stage: 'automations' } })
    out.automations = { error: true }
  }

  try {
    out.recurring = await generateRecurringJobs(supabase)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', context: { stage: 'recurring' } })
    out.recurring = { error: true }
  }

  try {
    out.overdueReminders = await sendOverdueReminders(supabase)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', context: { stage: 'overdue_reminders' } })
    out.overdueReminders = { error: true }
  }

  try {
    out.jobReminders = await sendJobReminders(supabase)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', context: { stage: 'job_reminders' } })
    out.jobReminders = { error: true }
  }

  // Prune idempotency keys older than 24h — they only guard the brief window
  // between an offline mutation and its sync, so old rows are pure housekeeping.
  try {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const { error } = await supabase.from('idempotency_keys').delete().lt('created_at', cutoff)
    out.idempotencyKeys = error ? { error: true } : { pruned: true }
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', context: { stage: 'idempotency_prune' } })
    out.idempotencyKeys = { error: true }
  }

  return NextResponse.json(out)
}
