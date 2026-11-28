import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { parseBody } from '@/lib/http'

export const runtime = 'nodejs'

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({
    p256dh: z.string().max(500),
    auth: z.string().max(500),
  }),
  userAgent: z.string().max(400).optional(),
})

// Stores (or refreshes) the current device's push subscription against the
// signed-in user. Endpoint is UNIQUE, so re-subscribing the same device upserts.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('id, org_id')
    .eq('supabase_auth_id', user.id)
    .single()
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = await parseBody(req, subscriptionSchema)
  if (!parsed.ok) return parsed.response
  const { endpoint, keys, userAgent } = parsed.data

  const { error } = await supabase
    .from('push_subscriptions')
    .upsert(
      {
        org_id: profile.org_id,
        user_id: profile.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: userAgent ?? null,
      },
      { onConflict: 'endpoint' },
    )

  if (error) return NextResponse.json({ error: 'Could not save subscription' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
