export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/http'
import { zShortText, zLongText } from '@/lib/validation/common'
import { getGmailAccessToken } from '@/lib/gmail'
import { resolveSenderSignatureHtml } from '@/lib/emails/signature'
import { loadQuoteSendContext } from '@/lib/emails/quote-send-context'
import { buildQuoteEmail, defaultQuoteMessage, defaultQuoteSubject } from '@/lib/emails/quote-email'
import { documentSiteLine } from '@/lib/address'

const previewSchema = z.object({
  subject: zShortText(300).optional(),
  message: zLongText(10_000).optional(),
})

// Renders the exact branded email the customer will receive — same shell,
// signature and defaults as the real send — WITHOUT sending anything or
// touching the quote's status. Powers the live preview in "Review & send".
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const ctx = await loadQuoteSendContext(req, id)
  if ('error' in ctx) return ctx.error
  const { supabase, profile, quote, org, orgEmail, shell, approvalUrl, firstName } = ctx

  const parsed = await parseBody(req, previewSchema)
  if (!parsed.ok) return parsed.response
  const subject = parsed.data.subject || defaultQuoteSubject(shell.orgName, documentSiteLine(ctx.quote.service_address))
  const message = parsed.data.message || defaultQuoteMessage(firstName, shell.orgName)

  // Best-effort signature: only the (never-hit, per resolveSenderSignatureHtml's
  // own contract) Gmail-signature fallback path needs a real token, so a
  // missing/expired Gmail connection must not block previewing.
  let accessToken = ''
  try {
    accessToken = await getGmailAccessToken(profile.org_id, profile.id)
  } catch {
    // Preview without a live Gmail token — still resolves the CRM-built signature.
  }
  shell.signatureHtml = await resolveSenderSignatureHtml(supabase, profile.id, profile.org_id, accessToken, {
    name: org?.name ?? null, phone: org?.phone ?? null, email: orgEmail, logoUrl: shell.logoUrl,
  })

  const { html, text } = buildQuoteEmail({ message, shell, total: Number(quote.total), approvalUrl })
  return NextResponse.json({ subject, html, text })
}
