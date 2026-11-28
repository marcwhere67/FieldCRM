export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient, createServiceClient } from '@/lib/supabase/server'
import { parseBody } from '@/lib/http'
import { formatDateTime } from '@/lib/format'
import { notifyJobCompleted, notifyJobAssigned } from '@/lib/notifications'

// Fire-and-forget push trigger for job events. Job status/assignment are written
// client-side (browser Supabase client), so the UI calls this after a successful
// write to fan out the right push. Best-effort: returns ok even if nothing sends.
const schema = z.object({ event: z.enum(['completed', 'created']) })

export async function POST(req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users').select('id, org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response

  const admin = createServiceClient()
  const { data: job } = await admin
    .from('jobs')
    .select('id, org_id, title, scheduled_start, assigned_users, contacts!jobs_contact_id_fkey(first_name, last_name)')
    .eq('id', jobId)
    .eq('org_id', profile.org_id) // scope to caller's org
    .single()
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

  if (parsed.data.event === 'completed') {
    const c = Array.isArray(job.contacts) ? job.contacts[0] : job.contacts
    await notifyJobCompleted(
      profile.org_id,
      { title: job.title, customerName: c ? `${c.first_name} ${c.last_name}`.trim() : null, jobId: job.id },
      profile.id,
    )
  } else {
    await notifyJobAssigned(
      profile.org_id,
      { title: job.title, when: job.scheduled_start ? formatDateTime(job.scheduled_start) : null, jobId: job.id },
      Array.isArray(job.assigned_users) ? job.assigned_users : [],
      profile.id,
    )
  }

  return NextResponse.json({ ok: true })
}
