export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/http'
import { zShortText, zLongText } from '@/lib/validation/common'
import { validateTaxInvoice } from '@/lib/validation/tax-invoice'
import { getGmailAccessToken } from '@/lib/gmail'
import { resolveSenderSignatureHtml } from '@/lib/emails/signature'
import { loadInvoiceSendContext } from '@/lib/emails/invoice-send-context'
import { buildInvoiceEmail, defaultInvoiceMessage, defaultInvoiceSubject } from '@/lib/emails/invoice-email'
import { contactName } from '@/lib/tac'
import { documentSiteLine } from '@/lib/address'

const previewSchema = z.object({
  subject: zShortText(300).optional(),
  message: zLongText(10_000).optional(),
})

// Renders the exact branded email the customer will receive — same shell,
// signature and defaults as the real send — WITHOUT sending anything,
// assigning an invoice number, or touching status. Also surfaces the same
// tax-invoice compliance check the real send blocks on, so a bad invoice is
// caught while previewing instead of only at the moment of clicking Send.
// finalizeNumber=false: never burns a number just for a preview.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadInvoiceSendContext(req, id, false)
  if ('error' in ctx) return ctx.error
  const { supabase, profile, invoice, org, contact, orgEmail, shell, balanceDue, dueText, bankHtml, bankText, firstName } = ctx

  const parsed = await parseBody(req, previewSchema)
  if (!parsed.ok) return parsed.response
  // A TAC invoice is read by the insurer, not the client, so its defaults
  // differ — kept in step with the send route's own defaults (SPEC §9).
  const tacClient = invoice.is_tac ? contactName(contact) : ''
  const tacClaim = invoice.is_tac ? contact?.tac_claim_number ?? null : null
  const subject = parsed.data.subject || (invoice.is_tac
    ? `Invoice ${invoice.invoice_number ?? ''} — ${tacClient}` + (tacClaim ? ` (claim ${tacClaim})` : '')
    : defaultInvoiceSubject(shell.orgName, invoice.invoice_number, documentSiteLine(invoice.service_address)))
  const message = parsed.data.message || (invoice.is_tac
    ? `Please find attached invoice ${invoice.invoice_number ?? ''} for services provided to ${tacClient}`
      + (tacClaim ? `, TAC claim ${tacClaim}` : '') + '.'
    : defaultInvoiceMessage(firstName, shell.orgName))

  const buyerName = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim() || null
  const compliance = validateTaxInvoice({
    total: Number(invoice.total),
    tax: Number(invoice.tax ?? 0),
    supplierName: org?.name ?? null,
    supplierAbn: org?.abn ?? null,
    issueDate: invoice.created_at ?? null,
    lineItems: invoice.line_items,
    buyerName,
    buyerAbn: null,
  })

  // Best-effort signature — same rationale as the quote preview route.
  let accessToken = ''
  try {
    accessToken = await getGmailAccessToken(profile.org_id, profile.id)
  } catch {
    // Preview without a live Gmail token — still resolves the CRM-built signature.
  }
  shell.signatureHtml = await resolveSenderSignatureHtml(supabase, profile.id, profile.org_id, accessToken, {
    name: org?.name ?? null, phone: org?.phone ?? null, email: orgEmail, logoUrl: shell.logoUrl,
  })

  const { html, text } = buildInvoiceEmail({ message, shell, balanceDue, dueText, bankHtml, bankText })
  return NextResponse.json({
    subject, html, text,
    blockingIssues: compliance.blockingIssues,
    warnings: compliance.warnings,
  })
}
