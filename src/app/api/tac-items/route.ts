import { NextResponse } from 'next/server'
import { requireRole, parseBody, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { tacItemSchema } from '@/lib/validation/tac'
import { createClient } from '@/lib/supabase/server'

// GET → the active library, for the item picker on a TAC invoice line.
// Readable by anyone in the org (a technician needs to see codes); writing is
// manager-only below, because rates are pricing.
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return jsonError('Unauthorized', 401)

  const { data: profile } = await supabase
    .from('users').select('org_id').eq('supabase_auth_id', user.id).single()
  if (!profile) return jsonError('Profile not found', 404)

  const { data, error } = await supabase
    .from('tac_items')
    .select('id, code, description, rate, unit, tax_treatment')
    .eq('org_id', profile.org_id)
    .eq('active', true)
    .order('code')

  if (error) return jsonError(friendlyDbError(error), 400)
  return NextResponse.json(data ?? [])
}

// The tenant's own TAC/MBS item library (SPEC §9). Same shape as the product
// catalogue routes: the zod schema is the column allowlist, org_id is applied
// server-side last. Managers only — these are rates.
export async function POST(req: Request) {
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const parsed = await parseBody(req, tacItemSchema)
  if (!parsed.ok) return parsed.response

  const { data, error } = await supabase
    .from('tac_items')
    .insert({ ...parsed.data, org_id: profile.org_id })
    .select()
    .single()

  if (error) {
    // idx_tac_items_org_code is unique: a duplicate code is always a typo.
    if (error.code === '23505') {
      return jsonError(`You already have an item with the code “${parsed.data.code}”.`, 409)
    }
    return jsonError(friendlyDbError(error), 400)
  }
  return NextResponse.json(data)
}
