export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody, jsonError, friendlyDbError } from '@/lib/http'
import { zShortText, zLongText } from '@/lib/validation/common'
import { getGmailAccessToken, sendEmailViaGmail } from '@/lib/gmail'
import { resolveSenderSignatureHtml } from '@/lib/emails/signature'
import { captureError } from '@/lib/monitor'
import { loadQuoteSendContext } from '@/lib/emails/quote-send-context'
import {
  buildQuoteEmail, defaultQuoteMessage, defaultQuoteSubject,
} from '@/lib/emails/quote-email'
import { ccFor } from '@/lib/recipients'
import { documentSiteLine } from '@/lib/address'

const SOURCE = 'api/quotes/[id]/send'

// The "Review & send" modal may override the subject/body; both are optional
// and fall back to the generated defaults.
const sendSchema = z.object({
  subject: zShortText(300).optional(),
  message: zLongText(10_000).optional(),
  cc: zShortText(500).optional(),
})

// GET → the default editable draft for the "Review & send" modal.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadQuoteSendContext(req, id)
  if ('error' in ctx) return ctx.error
  return NextResponse.json({
    to: ctx.contactEmail,
    subject: defaultQuoteSubject(ctx.shell.orgName, documentSiteLine(ctx.quote.service_address)),
    ...(ctx.recipientIsOverride ? { recipientLabel: "This client's quote address, not their main email" } : {}),
    ...(ctx.standingCc ? { standingCc: ctx.standingCc } : {}),
    message: defaultQuoteMessage(ctx.firstName, ctx.shell.orgName),
  })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadQuoteSendContext(req, id)
  if ('error' in ctx) return ctx.error
  const { supabase, profile, quote, org, orgEmail, contactEmail, shell, approvalUrl, firstName } = ctx

  const parsed = await parseBody(req, sendSchema)
  if (!parsed.ok) return parsed.response
  const subject = parsed.data.subject || defaultQuoteSubject(shell.orgName, documentSiteLine(ctx.quote.service_address))
  const message = parsed.data.message || defaultQuoteMessage(firstName, shell.orgName)

  let sent = false
  let warning: string | null = null

  try {
    const accessToken = await getGmailAccessToken(profile.org_id, profile.id)

    shell.signatureHtml = await resolveSenderSignatureHtml(supabase, profile.id, profile.org_id, accessToken, {
      name: org?.name ?? null, phone: org?.phone ?? null, email: orgEmail, logoUrl: shell.logoUrl,
    })
    const { html, text } = buildQuoteEmail({ message, shell, total: Number(quote.total), approvalUrl })
    const fromHeader = shell.orgName ? `"${shell.orgName.replace(/"/g, '')}" <${orgEmail}>` : orgEmail
    // No PDF attachment — the approval link always reflects the quote's
    // current line items/total, so there's no static snapshot to go stale if
    // it's edited after this send. The PDF stays available any time via
    // Share/Download on the quote page (/api/quotes/[id]/pdf), rendered live.
    await sendEmailViaGmail(accessToken, fromHeader, contactEmail, subject, html, text, [], ccFor(ctx.contact, parsed.data.cc))
    sent = true
  } catch (err) {
    await captureError(err, {
      source: SOURCE, level: 'warning', orgId: profile.org_id, userId: profile.id,
      context: { stage: 'gmail_send', quoteId: id },
    })
    warning = err instanceof Error ? err.message : 'Failed to send email'
  }

  // Do NOT mark the quote as sent if the email never went out — surface the real error.
  if (!sent) {
    return NextResponse.json({ sent: false, error: warning ?? 'Email could not be sent' }, { status: 502 })
  }

  // First send promotes draft → sent; a resend keeps the current status
  // (e.g. approved/declined) and only refreshes sent_at.
  const nextStatus = quote.status === 'draft' ? 'sent' : quote.status
  const { error } = await supabase
    .from('quotes').update({ status: nextStatus, sent_at: new Date().toISOString(), sent_by: profile.id }).eq('id', id)

  if (error) {
    await captureError(error, {
      source: SOURCE, level: 'error', orgId: profile.org_id, userId: profile.id,
      context: { stage: 'status_update', quoteId: id },
    })
    return jsonError(friendlyDbError(error), 500)
  }

  return NextResponse.json({ sent: true })
}
