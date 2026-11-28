import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { parseBody } from '@/lib/http'

export const runtime = 'nodejs'

const schema = z.object({ endpoint: z.string().url().max(1000) })

// Removes the current device's subscription. RLS scopes the delete to the
// signed-in user's own rows, so the endpoint alone is a safe identifier.
export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await parseBody(req, schema)
  if (!parsed.ok) return parsed.response

  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', parsed.data.endpoint)

  if (error) return NextResponse.json({ error: 'Could not remove subscription' }, { status: 500 })
  return NextResponse.json({ ok: true })
}
