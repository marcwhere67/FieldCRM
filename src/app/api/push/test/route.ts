import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { sendPushToOrg } from '@/lib/push'

export const runtime = 'nodejs'

// Fires a test push to every device the signed-in user's org has subscribed —
// lets someone confirm "Enable lead alerts" actually reaches their phone.
export async function POST() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('org_id')
    .eq('supabase_auth_id', user.id)
    .single()
  if (!profile) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  await sendPushToOrg(profile.org_id, {
    title: 'Test alert ✓',
    body: 'Lead notifications are working on this device.',
    url: '/pipeline',
    tag: 'fieldcrm-test',
  })

  return NextResponse.json({ ok: true })
}
