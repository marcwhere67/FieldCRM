export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import React from 'react'
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer'
import { createClient } from '@/lib/supabase/server'
import { ReceiptPDF } from '@/lib/pdf/receipt-pdf'
import { melbourneDateOnly } from '@/lib/format'
import { resolveTacClient } from '@/lib/tac'

// Download the receipt PDF for a recorded payment (same document as the receipt email).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: profile } = await supabase
    .from('users')
    .select('id, org_id')
    .eq('supabase_auth_id', user.id)
    .single()
  if (!profile) return NextResponse.json({ error: 'Profile not found' }, { status: 404 })

  const { data: payment } = await supabase
    .from('payments')
    .select('id, org_id, invoice_id, receipt_number, amount, method, recorded_at, reference, contacts!payments_contact_id_fkey(first_name, last_name, email, phone, address_line1, suburb, state, postcode, tac_claim_number, date_of_birth, tac_date_of_accident)')
    .eq('id', id)
    .eq('org_id', profile.org_id)
    .single()
  if (!payment || !payment.invoice_id) return NextResponse.json({ error: 'Payment not found' }, { status: 404 })

  const [{ data: invoice }, { data: org }, { data: allPayments }] = await Promise.all([
    supabase.from('invoices')
      .select('invoice_number, total, deposit_credit, is_tac, tac_purchase_order, tac_snapshot, jobs!invoices_job_id_fkey(scheduled_start, actual_start)')
      .eq('id', payment.invoice_id)
      .single(),
    supabase.from('organisations')
      .select('name, abn, phone, email, address')
      .eq('id', profile.org_id)
      .single(),
    supabase.from('payments').select('amount').eq('invoice_id', payment.invoice_id),
  ])
  if (!invoice) return NextResponse.json({ error: 'Invoice not found' }, { status: 404 })

  const totalPaid = (allPayments ?? []).reduce((s, p) => s + Number(p.amount), 0)
  const amountOwed = Number(invoice.total) - Number(invoice.deposit_credit ?? 0)
  const balanceRemaining = Math.max(0, Math.round((amountOwed - totalPaid) * 100) / 100)

  const contact = Array.isArray(payment.contacts) ? payment.contacts[0] : payment.contacts
  const job = Array.isArray(invoice.jobs) ? invoice.jobs[0] : invoice.jobs
  const serviceSrc = job?.actual_start ?? job?.scheduled_start
  const tacClient = invoice.is_tac ? resolveTacClient(invoice.tac_snapshot, contact) : null

  const pdfBuffer = await renderToBuffer(
    React.createElement(ReceiptPDF, {
      payment,
      invoice: { invoice_number: invoice.invoice_number, total: Number(invoice.total) },
      org: org ?? { name: 'Us', abn: null, phone: null, email: null, address: null },
      contact,
      balanceRemaining,
      serviceDate: serviceSrc ? melbourneDateOnly(serviceSrc) : null,
      // A TAC receipt names the TAC as payer, with the client and claim number
      // as the claim reference (SPEC.md §9).
      tac: tacClient
        ? {
            clientName: tacClient.name,
            claimNumber: tacClient.claim_number,
            purchaseOrder: invoice.tac_purchase_order ?? null,
          }
        : null,
    }) as React.ReactElement<DocumentProps>,
  )

  return new NextResponse(new Uint8Array(pdfBuffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${payment.receipt_number}.pdf"`,
      'Cache-Control': 'private, no-store',
    },
  })
}
