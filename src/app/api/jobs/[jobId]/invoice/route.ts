import { NextResponse } from 'next/server'
import { requireRole, jsonError, friendlyDbError, MANAGER_ROLES } from '@/lib/http'
import { melbourneDateOnly } from '@/lib/format'
import { captureError } from '@/lib/monitor'
import { loadBillingDefaults } from '@/lib/billing-defaults'

const SOURCE = 'api/jobs/[jobId]/invoice'

interface LineItem {
  item?: string
  description: string
  quantity: number
  unit_price: number
  tax_rate: number
  subtotal: number
}

export async function POST(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params

  // Invoices are manager+ only (matches Track A RLS).
  const auth = await requireRole(MANAGER_ROLES)
  if (!auth.ok) return auth.response
  const { profile, supabase } = auth.data

  const { data: job } = await supabase
    .from('jobs')
    .select('id, org_id, contact_id, quote_id, title, invoice_id, materials_used, line_items')
    .eq('id', jobId)
    .eq('org_id', profile.org_id)
    .single()
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

  if (job.invoice_id) {
    return NextResponse.json({ error: 'This job already has an invoice', id: job.invoice_id }, { status: 409 })
  }

  // The client's saved billing defaults (SPEC §10 A). Read before the lines are
  // built, because `is_tac_default` decides who this invoice is addressed to —
  // without it a TAC client's converted job produces an invoice pointed at the
  // injured person (SPEC §9).
  const defaults = await loadBillingDefaults(supabase, profile.org_id, job.contact_id)

  // Build line items: prefer the linked quote's items, then job materials, then
  // the client's saved defaults, else a single line from the title.
  let lineItems: LineItem[] = []

  if (job.quote_id) {
    const { data: quote } = await supabase
      .from('quotes').select('line_items').eq('id', job.quote_id).eq('org_id', profile.org_id).single()
    if (quote?.line_items && Array.isArray(quote.line_items) && quote.line_items.length > 0) {
      lineItems = quote.line_items as LineItem[]
    }
  }

  // Recurring/agreement jobs carry their agreed price directly on the job.
  if (lineItems.length === 0 && Array.isArray(job.line_items) && job.line_items.length > 0) {
    lineItems = job.line_items as LineItem[]
  }

  if (lineItems.length === 0 && Array.isArray(job.materials_used) && job.materials_used.length > 0) {
    lineItems = job.materials_used.map((m: { name: string; qty: number; unit_price: number }) => ({
      description: m.name,
      quantity: Number(m.qty) || 1,
      unit_price: Number(m.unit_price) || 0,
      tax_rate: 10,
      subtotal: (Number(m.qty) || 1) * (Number(m.unit_price) || 0),
    }))
  }

  if (lineItems.length === 0 && defaults.lines.length > 0) {
    lineItems = defaults.lines as LineItem[]
  }

  if (lineItems.length === 0) {
    lineItems = [{ item: job.title, description: '', quantity: 1, unit_price: 0, tax_rate: 10, subtotal: 0 }]
  }

  const { data: org } = await supabase
    .from('organisations').select('default_payment_terms_days').eq('id', profile.org_id).single()
  const termsDays = org?.default_payment_terms_days ?? 14
  const dueDate = melbourneDateOnly(new Date(Date.now() + termsDays * 86400000))

  // invoice_number + totals are assigned by DB triggers (Track A).
  const { data: invoice, error: invErr } = await supabase
    .from('invoices')
    .insert({
      org_id: profile.org_id,
      contact_id: job.contact_id,
      job_id: job.id,
      quote_id: job.quote_id ?? null,
      status: 'draft',
      invoice_type: 'standard',
      line_items: lineItems,
      due_date: dueDate,
      // Flippable on the draft afterwards: a TAC client's private-pay job can
      // still be billed to them directly (SPEC §10 A).
      is_tac: defaults.is_tac_default,
    })
    .select('id')
    .single()

  if (invErr || !invoice) {
    await captureError(invErr ?? new Error('Invoice insert returned no row'), {
      source: SOURCE, level: 'critical', orgId: profile.org_id, userId: profile.id,
      context: { jobId: job.id, quoteId: job.quote_id ?? null },
    })
    return jsonError(invErr ? friendlyDbError(invErr) : 'Failed to create invoice', 400)
  }

  const { error: jobErr } = await supabase
    .from('jobs')
    .update({ invoice_id: invoice.id, status: 'invoiced' })
    .eq('id', job.id)

  if (jobErr) {
    // Invoice exists but the link failed — surface it rather than pretending all is well.
    await captureError(jobErr, {
      source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
      context: { jobId: job.id, invoiceId: invoice.id },
    })
    return NextResponse.json(
      { id: invoice.id, warning: 'Invoice created but job status was not updated' },
      { status: 200 },
    )
  }

  return NextResponse.json({ id: invoice.id })
}
