import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody, requireRole, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { zLineItems, zUuid } from '@/lib/validation/common'
import { zServiceAddress } from '@/lib/validation/address'
import { tacInvoiceFieldsSchema } from '@/lib/validation/tac'
import { resolveDocumentAddress } from '@/lib/properties'
import { captureError } from '@/lib/monitor'
import { rememberBillingDefaults } from '@/lib/billing-defaults'

const SOURCE = 'api/invoices/[id]'

const bodySchema = z.object({
  line_items: zLineItems.min(1, 'Add at least one line item'),
  property_id: zUuid.nullish(),
  service_address: zServiceAddress.nullish(),
  save_new: z.boolean().optional().default(false),
  // Remember these lines as the client's defaults (SPEC §10 A).
  remember_defaults: z.boolean().optional().default(true),
}).extend(tacInvoiceFieldsSchema.partial().shape)

// Amend an existing invoice's line items (scope changes / add-ons). Only
// unpaid, non-void invoices can be edited — a paid or part-paid invoice must
// stay as issued, so extra work goes on a NEW invoice instead. Totals are
// recomputed by the recompute_document_totals trigger on line_items update,
// so we send line_items only (same as POST /api/invoices). The invoice_number
// is never touched, so gapless numbering is unaffected.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const body = await parseBody(req, bodySchema)
  if (!body.ok) return body.response
  const { line_items } = body.data

  const { data: invoice } = await supabase
    .from('invoices')
    .select('id, status, amount_paid, contact_id')
    .eq('id', id)
    .eq('org_id', profile.org_id)
    .single()
  if (!invoice) return jsonError('Invoice not found', 404)

  if (invoice.status === 'void') {
    return jsonError('A void invoice can’t be edited.', 422)
  }
  if (Number(invoice.amount_paid ?? 0) > 0) {
    return jsonError('This invoice already has a payment recorded and can’t be edited. Create a new invoice for the additional work.', 422)
  }

  let address: { property_id: string | null; service_address: unknown }
  try {
    address = await resolveDocumentAddress(supabase, profile.org_id, invoice.contact_id, body.data)
  } catch (err) {
    await captureError(err, { source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id, context: { invoiceId: id, step: 'save_address' } })
    return jsonError("Couldn't save the address", 400)
  }

  const { error } = await supabase
    .from('invoices')
    .update({
      line_items,
      property_id: address.property_id,
      service_address: address.service_address,
      // TAC fields (SPEC §9) — only written when the editor sends them.
      // Switching the flag OFF must clear the TAC-only columns in the same
      // statement: invoices_tac_fields_require_is_tac would otherwise reject
      // the update for leaving an orphan purchase order or snapshot behind.
      ...(body.data.is_tac === undefined
        ? body.data.tac_purchase_order === undefined
          ? {}
          : { tac_purchase_order: body.data.tac_purchase_order ?? null }
        : body.data.is_tac
          ? { is_tac: true, tac_purchase_order: body.data.tac_purchase_order ?? null }
          : { is_tac: false, tac_purchase_order: null, tac_snapshot: null }),
    })
    .eq('id', id)
    .eq('org_id', profile.org_id)

  if (error) {
    await captureError(error, {
      source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
      context: { invoiceId: id },
    })
    return jsonError(friendlyDbError(error), 500)
  }

  if (body.data.remember_defaults && invoice.contact_id) {
    await rememberBillingDefaults(
      supabase, profile.org_id, invoice.contact_id, line_items,
      body.data.is_tac ?? false,
    )
  }

  return NextResponse.json({ id, status: invoice.status })
}

/**
 * Delete a draft invoice (SPEC §10 D).
 *
 * Only while `status = 'draft'` and never sent. A real delete, not a void:
 * a draft holds no invoice number — assign_invoice_number() returns early for
 * drafts and finalize_invoice_number() draws the number at send — so there is
 * no number to release and nothing for the sequence to gap. Anything already
 * numbered (a sent invoice, or a deposit invoice inserted as `sent`) is
 * refused here and stays void-only, which is what keeps numbering gapless.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const { data: invoice } = await supabase
    .from('invoices')
    .select('id, status, sent_at, amount_paid, invoice_number, job_id')
    .eq('id', id)
    .eq('org_id', profile.org_id)
    .single()
  if (!invoice) return jsonError('Invoice not found', 404)

  if (invoice.status !== 'draft' || invoice.sent_at) {
    return jsonError('Only an unsent draft can be deleted. Void this invoice instead.', 409)
  }
  if (invoice.invoice_number) {
    // Belt and braces: a numbered draft should not exist, and deleting one
    // would leave a hole in a sequence the ATO expects to be unbroken.
    return jsonError('This draft already has an invoice number and cannot be deleted. Void it instead.', 409)
  }
  if (Number(invoice.amount_paid ?? 0) > 0) {
    return jsonError('This invoice has a payment recorded against it. Void it instead.', 409)
  }

  // payments.invoice_id is NOT NULL with no cascade, so a payment row would
  // block the delete at the FK with an opaque error. Check first and say why.
  const { count: paymentCount } = await supabase
    .from('payments')
    .select('id', { count: 'exact', head: true })
    .eq('invoice_id', id)
  if ((paymentCount ?? 0) > 0) {
    return jsonError('This invoice has payments recorded against it. Void it instead.', 409)
  }

  // jobs.invoice_id references this row (RESTRICT), so the job is unlinked and
  // handed back to "completed" — it is invoiceable again, which is the point of
  // deleting the draft.
  if (invoice.job_id) {
    const { error: jobErr } = await supabase
      .from('jobs')
      .update({ invoice_id: null, status: 'completed' })
      .eq('id', invoice.job_id)
      .eq('org_id', profile.org_id)
    if (jobErr) return jsonError(`Could not unlink the job: ${friendlyDbError(jobErr)}`, 400)
  }

  // A job may point at this invoice without the invoice knowing (the link is
  // written job-side), so clear any stragglers before the delete.
  await supabase
    .from('jobs')
    .update({ invoice_id: null })
    .eq('invoice_id', id)
    .eq('org_id', profile.org_id)

  const { error } = await supabase
    .from('invoices')
    .delete()
    .eq('id', id)
    .eq('org_id', profile.org_id)

  if (error) {
    await captureError(error, {
      source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
      context: { invoiceId: id, stage: 'draft_delete' },
    })
    return jsonError(friendlyDbError(error), 400)
  }

  return NextResponse.json({ deleted: true, id })
}
