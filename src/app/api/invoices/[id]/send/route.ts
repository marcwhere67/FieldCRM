export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import React from 'react'
import { z } from 'zod'
import { renderToBuffer, type DocumentProps } from '@react-pdf/renderer'
import { parseBody, jsonError, friendlyDbError } from '@/lib/http'
import { zShortText, zLongText } from '@/lib/validation/common'
import { validateTaxInvoice } from '@/lib/validation/tax-invoice'
import { validateTacInvoice, isTacDomain } from '@/lib/validation/tac'
import { ccFor } from '@/lib/recipients'
import { documentSiteLine } from '@/lib/address'
import { TacInvoicePDF } from '@/lib/pdf/tac-invoice-pdf'
import { resolveTacClient, buildTacSnapshot, contactName, formatContactAddress } from '@/lib/tac'
import { getGmailAccessToken, sendEmailViaGmail } from '@/lib/gmail'
import { resolveSenderSignatureHtml } from '@/lib/emails/signature'
import { InvoicePDF } from '@/lib/pdf/invoice-pdf'
import { melbourneDateOnly } from '@/lib/format'
import { captureError } from '@/lib/monitor'
import { loadInvoiceSendContext } from '@/lib/emails/invoice-send-context'
import {
  buildInvoiceEmail, defaultInvoiceMessage, defaultInvoiceSubject,
} from '@/lib/emails/invoice-email'

const SOURCE = 'api/invoices/[id]/send'

// Optional subject/body overrides from the "Review & send" modal.
const sendSchema = z.object({
  subject: zShortText(300).optional(),
  message: zLongText(10_000).optional(),
  cc: zShortText(500).optional(),
})

// GET → the default editable draft for the "Review & send" modal.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadInvoiceSendContext(req, id, false)
  if ('error' in ctx) return ctx.error

  // A TAC invoice goes to the insurer, so the review screen must show the TAC
  // address and a TAC-worded email — never the client's, which would read as
  // though we were about to bill the injured person (SPEC §9).
  if (ctx.invoice.is_tac) {
    const client = contactName(ctx.contact)
    const claim = ctx.contact?.tac_claim_number ?? null
    const tacEmail = ctx.org?.tac_invoice_email?.trim() || null
    const readiness = validateTacInvoice({
      providerName: ctx.org?.provider_name ?? null,
      providerType: ctx.org?.provider_type ?? null,
      businessName: ctx.org?.name ?? null,
      businessAbn: ctx.org?.abn ?? null,
      businessAddress: ctx.org?.address ?? null,
      bankAccountName: ctx.org?.bank_account_name ?? null,
      bankBsb: ctx.org?.bank_bsb ?? null,
      bankAccountNumber: ctx.org?.bank_account_number ?? null,
      clientName: client || null,
      clientAddress: formatContactAddress(ctx.contact),
      clientClaimNumber: claim,
      clientDateOfBirth: ctx.contact?.date_of_birth ?? null,
      clientDateOfAccident: ctx.contact?.tac_date_of_accident ?? null,
      lineItems: ctx.invoice.line_items,
      issueDate: ctx.invoice.created_at ?? null,
    })
    return NextResponse.json({
      to: tacEmail ?? '',
      subject: `Invoice ${ctx.invoice.invoice_number ?? ''} — ${client}` + (claim ? ` (claim ${claim})` : ''),
      message:
        `Please find attached invoice ${ctx.invoice.invoice_number ?? ''} for services provided to ${client}` +
        (claim ? `, TAC claim ${claim}` : '') + '.',
      isTac: true,
      recipientLabel: 'TAC (the insurer) — not the client',
      blockingIssues: readiness.blockingIssues,
      warnings: readiness.warnings,
      ...(tacEmail && !isTacDomain(tacEmail)
        ? { addressWarning: `${tacEmail} is not a tac.vic.gov.au address — check Settings before sending.` }
        : {}),
      ...(tacEmail ? {} : { addressWarning: 'No TAC invoicing email is set. Add it in Settings → Business.' }),
    })
  }

  return NextResponse.json({
    to: ctx.contactEmail,
    subject: defaultInvoiceSubject(ctx.shell.orgName, ctx.invoice.invoice_number, documentSiteLine(ctx.invoice.service_address)),
    message: defaultInvoiceMessage(ctx.firstName, ctx.shell.orgName),
    // Say so when invoices go somewhere other than the contact's main address
    // (e.g. a builder's accounts payable), so it is never a surprise.
    ...(ctx.recipientIsOverride ? { recipientLabel: "This client's invoice address, not their main email" } : {}),
    ...(ctx.standingCc ? { standingCc: ctx.standingCc } : {}),
  })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadInvoiceSendContext(req, id, true)
  if ('error' in ctx) return ctx.error
  const { supabase, profile, invoice, org, contact, orgEmail, contactEmail, shell, balanceDue, dueText, bankHtml, bankText, firstName, standingCc } = ctx

  const parsed = await parseBody(req, sendSchema)
  if (!parsed.ok) return parsed.response

  // ---------------------------------------------------------------------
  // TAC invoices take a different route entirely (SPEC §9): they go to the
  // insurer's invoicing address, never to `contactEmail` — the contact here is
  // the injured client, who must never be asked to pay what the TAC owes.
  // ---------------------------------------------------------------------
  if (invoice.is_tac) {
    const tacEmail = org?.tac_invoice_email?.trim() || null
    if (!tacEmail) {
      return jsonError(
        'No TAC invoicing email is set. Add it in Settings → Business → TAC Invoicing before sending.',
        422,
        { isTac: true },
      )
    }
    // A TAC invoice carries the client's claim number, date of birth and home
    // address, so a mistyped domain is a disclosure rather than a bounce.
    if (!isTacDomain(tacEmail)) {
      return jsonError(
        `The TAC invoicing address (${tacEmail}) is not a tac.vic.gov.au address. ` +
          'Correct it in Settings before sending — a TAC invoice contains the client\'s personal details.',
        422,
        { isTac: true },
      )
    }

    const readiness = validateTacInvoice({
      providerName: org?.provider_name ?? null,
      providerType: org?.provider_type ?? null,
      businessName: org?.name ?? null,
      businessAbn: org?.abn ?? null,
      businessAddress: org?.address ?? null,
      bankAccountName: org?.bank_account_name ?? null,
      bankBsb: org?.bank_bsb ?? null,
      bankAccountNumber: org?.bank_account_number ?? null,
      clientName: contactName(contact) || null,
      clientAddress: formatContactAddress(contact),
      clientClaimNumber: contact?.tac_claim_number ?? null,
      clientDateOfBirth: contact?.date_of_birth ?? null,
      clientDateOfAccident: contact?.tac_date_of_accident ?? null,
      lineItems: invoice.line_items,
      issueDate: invoice.created_at ?? null,
    })
    if (!readiness.ready) {
      return jsonError(
        `This TAC invoice isn't ready to send: ${readiness.blockingIssues.join(' ')}`,
        422,
        { isTac: true, blockingIssues: readiness.blockingIssues },
      )
    }

    // Freeze the client's claim details onto the invoice, so editing the
    // contact later can never alter a document already sent to the TAC.
    const snapshot = buildTacSnapshot(contact)

    try {
      const accessToken = await getGmailAccessToken(profile.org_id, profile.id)
      const pdfBuffer = await renderToBuffer(
        React.createElement(TacInvoicePDF, {
          invoice, org, client: resolveTacClient(snapshot, contact),
        }) as React.ReactElement<DocumentProps>,
      )
      const tacSubject =
        parsed.data.subject ||
        `Invoice ${invoice.invoice_number} — ${contactName(contact)}` +
          (snapshot.claim_number ? ` (claim ${snapshot.claim_number})` : '')
      const tacBody =
        parsed.data.message ||
        `Please find attached invoice ${invoice.invoice_number} for services provided to ` +
          `${contactName(contact)}` +
          (snapshot.claim_number ? `, TAC claim ${snapshot.claim_number}` : '') +
          `.`
      const fromHeader = shell.orgName ? `"${shell.orgName.replace(/"/g, '')}" <${orgEmail}>` : orgEmail

      // Same branded shell as every other invoice email — logo, amount panel,
      // bank block and the real signature — rather than bare HTML. Only the
      // wording differs, because the reader is the insurer, not the client.
      shell.signatureHtml = await resolveSenderSignatureHtml(supabase, profile.id, profile.org_id, accessToken, {
        name: org?.name ?? null, phone: org?.phone ?? null, email: orgEmail, logoUrl: shell.logoUrl,
      })
      const { html: tacHtml, text: tacText } = buildInvoiceEmail({
        message: tacBody, shell, balanceDue, dueText, bankHtml, bankText,
      })

      await sendEmailViaGmail(
        accessToken, fromHeader, tacEmail, tacSubject, tacHtml, tacText,
        [{ filename: `${invoice.invoice_number}.pdf`, content: Buffer.from(pdfBuffer), mimeType: 'application/pdf' }],
        ccFor(contact, parsed.data.cc),
      )

      const nextStatus = invoice.status === 'draft' ? 'sent' : invoice.status
      const { error } = await supabase.from('invoices').update({
        status: nextStatus, sent_at: new Date().toISOString(), tac_snapshot: snapshot,
      }).eq('id', id)
      if (error) {
        await captureError(error, {
          source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
          context: { stage: 'tac_status_update', invoiceId: id },
        })
        return jsonError(friendlyDbError(error), 500)
      }

      return NextResponse.json({ sent: true, sentTo: tacEmail, warnings: readiness.warnings })
    } catch (err) {
      await captureError(err, {
        source: SOURCE, level: 'warning', orgId: profile.org_id, userId: profile.id,
        context: { stage: 'tac_gmail_send', invoiceId: id },
      })
      return NextResponse.json(
        { sent: false, error: err instanceof Error ? err.message : 'Email could not be sent' },
        { status: 502 },
      )
    }
  }
  const subject = parsed.data.subject || defaultInvoiceSubject(shell.orgName, invoice.invoice_number, documentSiteLine(invoice.service_address))
  const message = parsed.data.message || defaultInvoiceMessage(firstName, shell.orgName)

  // Block a non-compliant tax invoice before it goes out (SPEC.md §3, P1-5).
  const buyerName = [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim() || null
  const compliance = validateTaxInvoice({
    total: Number(invoice.total),
    tax: Number(invoice.tax ?? 0),
    supplierName: org?.name ?? null,
    supplierAbn: org?.abn ?? null,
    issueDate: invoice.created_at ?? null,
    lineItems: invoice.line_items,
    buyerName,
    buyerAbn: null, // contacts don't carry an ABN in the send query yet
  })
  if (!compliance.compliant) {
    return jsonError(
      `This tax invoice can't be sent yet: ${compliance.blockingIssues.join(' ')}`,
      422,
      { blockingIssues: compliance.blockingIssues },
    )
  }

  let sent = false
  let warning: string | null = null

  try {
    const accessToken = await getGmailAccessToken(profile.org_id, profile.id)

    // InvoicePDF expects `notes_client`; map from the invoice's `notes` column.
    const job = Array.isArray(invoice.jobs) ? invoice.jobs[0] : invoice.jobs
    const serviceSrc = job?.actual_start ?? job?.scheduled_start
    const invoicePdfData = {
      ...invoice,
      notes_client: invoice.notes ?? null,
      service_date: serviceSrc ? melbourneDateOnly(serviceSrc) : null,
    }
    const pdfBuffer = await renderToBuffer(
      React.createElement(InvoicePDF, { invoice: invoicePdfData, org, contact }) as React.ReactElement<DocumentProps>,
    )

    shell.signatureHtml = await resolveSenderSignatureHtml(supabase, profile.id, profile.org_id, accessToken, {
      name: org?.name ?? null, phone: org?.phone ?? null, email: orgEmail, logoUrl: shell.logoUrl,
    })
    const { html, text } = buildInvoiceEmail({ message, shell, balanceDue, dueText, bankHtml, bankText })
    const fromHeader = shell.orgName ? `"${shell.orgName.replace(/"/g, '')}" <${orgEmail}>` : orgEmail
    if (!contactEmail) return jsonError('Contact has no email address', 400)
    await sendEmailViaGmail(accessToken, fromHeader, contactEmail, subject, html, text, [
      { filename: `${invoice.invoice_number}.pdf`, content: Buffer.from(pdfBuffer), mimeType: 'application/pdf' },
    ], ccFor(contact, parsed.data.cc) ?? standingCc)
    sent = true
  } catch (err) {
    await captureError(err, {
      source: SOURCE, level: 'warning', orgId: profile.org_id, userId: profile.id,
      context: { stage: 'gmail_send', invoiceId: id },
    })
    warning = err instanceof Error ? err.message : 'Failed to send email'
  }

  if (!sent) {
    return NextResponse.json({ sent: false, error: warning ?? 'Email could not be sent' }, { status: 502 })
  }

  // First send promotes draft → sent; a resend keeps the current status
  // (e.g. partial/paid/overdue) and only refreshes sent_at.
  const nextStatus = invoice.status === 'draft' ? 'sent' : invoice.status
  const { error } = await supabase
    .from('invoices').update({ status: nextStatus, sent_at: new Date().toISOString() }).eq('id', id)

  if (error) {
    await captureError(error, {
      source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
      context: { stage: 'status_update', invoiceId: id },
    })
    return jsonError(friendlyDbError(error), 500)
  }

  // Warnings (e.g. no-ABN withholding) don't block the send but are worth showing.
  return NextResponse.json({ sent: true, warnings: compliance.warnings })
}
