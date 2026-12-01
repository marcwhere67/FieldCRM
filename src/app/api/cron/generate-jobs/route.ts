import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { generateRecurringJobs } from '@/lib/recurring'
import { captureError } from '@/lib/monitor'

const SOURCE = 'api/cron/generate-jobs'

// Rolls recurring service agreements forward into scheduled jobs (a year
// ahead, see generateRecurringJobs). Kept as a manual/unscheduled endpoint —
// the daily roll actually happens via api/cron/tick, which is the one
// registered in vercel.json.
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret && cronSecret !== 'placeholder') {
    if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }

  try {
    const supabase = createServiceClient()
    const { created } = await generateRecurringJobs(supabase)
    return NextResponse.json({ created })
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error' })
    return NextResponse.json({ error: 'Generation failed' }, { status: 500 })
  }
}
