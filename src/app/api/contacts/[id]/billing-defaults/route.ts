import { NextResponse } from 'next/server'
import { requireRole, parseBody, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { billingDefaultsSchema } from '@/lib/validation/billing-defaults'
import { createClient } from '@/lib/supabase/server'

// A client's saved billing defaults (SPEC §10 A) — the clean type, price and
// TAC item number that a new or converted invoice for this client starts from.
// Readable by anyone in the org; written by managers only, because these rows
// carry prices, which matches tac_items and the product catalogue.

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return jsonError('Unauthorized', 401)

  const { data: profile } = await supabase
    .from('users').select('org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return jsonError('Profile not found', 404)

  const { data, error } = await supabase
    .from('contact_billing_defaults')
    .select('is_tac_default, lines')
    .eq('contact_id', id)
    .eq('org_id', profile.org_id)
    .maybeSingle()

  if (error) return jsonError(friendlyDbError(error), 400)
  // No row is the normal state for most clients, and it must read as "no
  // defaults" rather than as an error.
  return NextResponse.json(data ?? { is_tac_default: false, lines: [] })
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const parsed = await parseBody(req, billingDefaultsSchema)
  if (!parsed.ok) return parsed.response

  // The contact must be ours before we write a row pointing at it — RLS would
  // catch it, but a 404 here is the honest answer rather than a policy error.
  const { data: contact } = await supabase
    .from('contacts').select('id').eq('id', id).eq('org_id', profile.org_id).maybeSingle()
  if (!contact) return jsonError('Contact not found', 404)

  // Blank lines are dropped rather than stored: an empty row would pre-fill an
  // invoice with a line that has nothing to say.
  const lines = parsed.data.lines.filter(
    l => (l.item ?? '').trim() !== '' || l.description.trim() !== '',
  )

  const { data, error } = await supabase
    .from('contact_billing_defaults')
    .upsert({
      org_id: profile.org_id,
      contact_id: id,
      is_tac_default: parsed.data.is_tac_default,
      lines,
    }, { onConflict: 'contact_id' })
    .select('is_tac_default, lines')
    .single()

  if (error) return jsonError(friendlyDbError(error), 400)
  return NextResponse.json(data)
}
