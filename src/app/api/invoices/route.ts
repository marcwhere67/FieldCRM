import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody, requireRole, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { zUuid, zLineItems } from '@/lib/validation/common'
import { zServiceAddress } from '@/lib/validation/address'
import { tacInvoiceFieldsSchema } from '@/lib/validation/tac'
import { resolveDocumentAddress } from '@/lib/properties'
import { melbourneDateOnly } from '@/lib/format'
import { captureError } from '@/lib/monitor'
import { rememberBillingDefaults } from '@/lib/billing-defaults'

const SOURCE = 'api/invoices'

const bodySchema = z.object({
  contact_id: zUuid,
  line_items: zLineItems.min(1, 'Add at least one line item'),
  property_id: zUuid.nullish(),
  service_address: zServiceAddress.nullish(),
  save_new: z.boolean().optional().default(false),
  // Remember these lines as the client's defaults (SPEC §10 A). On by default,
  // the same bargain as remember_rate on a logged clean: the common case is a
  // repeat job, and a one-off is a tickbox away.
  remember_defaults: z.boolean().optional().default(true),
}).extend(tacInvoiceFieldsSchema.partial().shape)

// Standalone invoice — no quote/job behind it. Used for clients billed
// per-visit with no quote step, e.g. Airbnb/property-manager cleans.
export async function POST(req: Request) {
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const body = await parseBody(req, bodySchema)
  if (!body.ok) return body.response
  const { contact_id, line_items } = body.data

  const { data: contact } = await supabase
    .from('contacts')
    .select('id')
    .eq('id', contact_id)
    .eq('org_id', profile.org_id)
    .single()
  if (!contact) return jsonError('Client not found', 404)

  let address: { property_id: string | null; service_address: unknown }
  try {
    address = await resolveDocumentAddress(supabase, profile.org_id, contact_id, body.data)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id, context: { contactId: contact_id, step: 'save_address' } })
    return jsonError("Couldn't save the address", 400)
  }

  const { data: org } = await supabase
    .from('organisations').select('default_payment_terms_days').eq('id', profile.org_id).single()
  const termsDays = org?.default_payment_terms_days ?? 14
  const dueDate = melbourneDateOnly(new Date(Date.now() + termsDays * 86400000))

  const { data: invoice, error: invErr } = await supabase
    .from('invoices')
    .insert({
      org_id: profile.org_id,
      contact_id,
      job_id: null,
      quote_id: null,
      status: 'draft',
      invoice_type: 'standard',
      line_items,
      due_date: dueDate,
      property_id: address.property_id,
      service_address: address.service_address,
      // Insurer billing (SPEC §9). The purchase order is only stored on a TAC
      // invoice — invoices_tac_fields_require_is_tac rejects it otherwise.
      is_tac: body.data.is_tac ?? false,
      tac_purchase_order: body.data.is_tac ? body.data.tac_purchase_order ?? null : null,
    })
    .select('id')
    .single()

  if (invErr || !invoice) {
    await captureError(invErr ?? new Error('Invoice insert returned no row'), {
      source: SOURCE, level: 'critical', orgId: profile.org_id, userId: profile.id,
      context: { contactId: contact_id },
    })
    return jsonError(invErr ? friendlyDbError(invErr) : 'Failed to create invoice', 400)
  }

  if (body.data.remember_defaults) {
    await rememberBillingDefaults(supabase, profile.org_id, contact_id, line_items, body.data.is_tac ?? false)
  }

  return NextResponse.json({ id: invoice.id })
}
