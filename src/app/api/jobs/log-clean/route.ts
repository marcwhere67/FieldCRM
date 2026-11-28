import { NextResponse } from 'next/server'
import { requireRole, parseBody, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { logCleanSchema, DEFAULT_TURNOVER_DESCRIPTION } from '@/lib/validation/job'
import { melbourneToUtcISO } from '@/lib/recurring'

// Logs an ad-hoc turnover clean (Airbnb) that has already happened.
//
// Airbnb cleans are driven by guest checkouts, so they have no fixed cadence
// and can't be modelled as a Service Agreement. This records the clean as a
// COMPLETED job priced at the client's flat rate, flags it `auto_invoice`, and
// leaves the caller to fire /api/jobs/[jobId]/complete-and-invoice — the same
// invoice-and-email path recurring jobs already use.
//
// Manager+ only. `jobs` is an operational table field staff CAN write under
// p0_lockdown, but logging a clean also raises an invoice and emails it to the
// customer — a financial action. It matches the UI reality too: /contacts is
// outside the field-role page allowlist in (app)/layout.tsx, so field staff
// can't reach the button that calls this.
export async function POST(req: Request) {
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const parsed = await parseBody(req, logCleanSchema)
  if (!parsed.ok) return parsed.response
  const { contact_id, service_date, rate, description, remember_rate } = parsed.data

  const { data: contact } = await supabase
    .from('contacts')
    .select('id, turnover_rate, turnover_description')
    .eq('id', contact_id)
    .eq('org_id', profile.org_id)
    .single()
  if (!contact) return jsonError('Contact not found', 404)

  const savedDescription = description?.trim() || null
  const title = savedDescription || DEFAULT_TURNOVER_DESCRIPTION

  // Salt Air is not GST-registered, so turnover line items carry tax_rate 0.
  // The DB totals trigger recomputes subtotal/tax/total from these, so the
  // client never sends money totals directly.
  const lineItems = [{
    description: title,
    quantity: 1,
    unit_price: rate,
    tax_rate: 0,
    subtotal: rate,
  }]

  // The clean is already done — record real start/end so the job reads
  // correctly on the schedule and the invoice picks up the right service date.
  const startedAt = melbourneToUtcISO(service_date, '09:00')
  const endedAt = melbourneToUtcISO(service_date, '11:00')

  const { data: job, error } = await supabase
    .from('jobs')
    .insert({
      org_id: profile.org_id,
      contact_id,
      title,
      job_type: 'one_off',
      status: 'completed',
      scheduled_start: startedAt,
      scheduled_end: endedAt,
      actual_start: startedAt,
      actual_end: endedAt,
      line_items: lineItems,
      auto_invoice: true,
    })
    .select('id, job_number')
    .single()

  if (error) return jsonError(friendlyDbError(error), 400)

  // Remember the rate AND the line description so the next turnover for this
  // client pre-fills the exact same billing line. Silent on failure — the clean
  // is already logged and that's the thing that matters.
  if (remember_rate) {
    const patch: { turnover_rate?: number; turnover_description?: string | null } = {}
    if (Number(contact.turnover_rate) !== rate) patch.turnover_rate = rate
    if ((contact.turnover_description ?? null) !== savedDescription) patch.turnover_description = savedDescription
    if (Object.keys(patch).length > 0) {
      await supabase
        .from('contacts')
        .update(patch)
        .eq('id', contact_id)
        .eq('org_id', profile.org_id)
    }
  }

  return NextResponse.json({ job })
}
