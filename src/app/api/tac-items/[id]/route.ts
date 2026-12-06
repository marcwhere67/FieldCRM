import { NextResponse } from 'next/server'
import { requireRole, parseBody, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { tacItemUpdateSchema } from '@/lib/validation/tac'

// Partial update — `active` alone is a valid body, which is the archive toggle.
// Items are archived rather than deleted: invoices already sent to the TAC cite
// the code, so it must stay resolvable.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const { id } = await params
  const parsed = await parseBody(req, tacItemUpdateSchema)
  if (!parsed.ok) return parsed.response
  if (Object.keys(parsed.data).length === 0) return jsonError('Nothing to update', 400)

  const { data, error } = await supabase
    .from('tac_items')
    .update(parsed.data)
    .eq('id', id)
    .eq('org_id', profile.org_id)
    .select()
    .single()

  if (error) {
    if (error.code === '23505') return jsonError('Another item already uses that code.', 409)
    return jsonError(friendlyDbError(error), 400)
  }
  return NextResponse.json(data)
}
