import { NextResponse } from 'next/server'
import { requireProfile, parseBody, jsonError, friendlyDbError } from '@/lib/http'
import { contactUpdateSchema } from '@/lib/validation/contact'

// Edit an existing contact. Any org member may update contacts — this matches
// the p0_lockdown RLS design (contacts are an *operational* table field staff
// can write) and the stage/assignee dropdowns already in ContactHeader.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const auth = await requireProfile()
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const parsed = await parseBody(req, contactUpdateSchema)
  if (!parsed.ok) return parsed.response

  const { data: contact, error } = await supabase
    .from('contacts')
    .update(parsed.data)
    .eq('id', id)
    .eq('org_id', profile.org_id)
    .select('id')
    .single()

  if (error) return jsonError(friendlyDbError(error), 400)
  if (!contact) return jsonError('Contact not found', 404)

  return NextResponse.json({ contact })
}
