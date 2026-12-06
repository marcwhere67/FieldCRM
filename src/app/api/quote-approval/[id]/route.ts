import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createServiceClient } from '@/lib/supabase/server'
import { rateLimit, clientIp } from '@/lib/rate-limit'
import { sendAsOrg, sendBrandedAsOrg } from '@/lib/org-mailer'
import { captureError } from '@/lib/monitor'
import { formatCurrencyExact } from '@/lib/format'
import { parseBody } from '@/lib/http'
import { recordQuoteEvent } from '@/lib/quote-events'
import { notifyQuoteDecision } from '@/lib/notifications'

const quoteActionSchema = z.object({
  action: z.enum(['approve', 'decline']),
  // Typed full name of the person accepting — stored as a lightweight
  // acceptance record (quotes.approved_by is a TEXT customer name).
  name: z.string().trim().max(120).optional(),
})

const SOURCE = 'api/quote-approval/[id]'
const QUOTE_FIELDS = 'id, status, valid_until, quote_number, org_id, total, contacts!quotes_contact_id_fkey(first_name, last_name, email, phone)'

// `sent_by` ships via a migration (2026-08-01_quote_sent_by.sql) that may not
// be applied to every environment yet. This is the public quote-approval
// endpoint — a missing column here must never break approve/decline for a
// waiting customer, so it falls back to the base field set (sent_by: null,
// meaning the confirmation email credits whichever Gmail account is connected
// instead of the specific sender).
async function fetchQuote(admin: ReturnType<typeof createServiceClient>, id: string) {
  const withSender = await admin.from('quotes').select(`${QUOTE_FIELDS}, sent_by`).eq('id', id).single()
  if (!withSender.error) return withSender.data

  await captureError(withSender.error, {
    source: SOURCE, level: 'warning', context: { stage: 'quote_fetch_with_sender', quoteId: id, hint: 'has 2026-08-01_quote_sent_by.sql been applied?' },
  })
  const base = await admin.from('quotes').select(QUOTE_FIELDS).eq('id', id).single()
  return base.data ? { ...base.data, sent_by: null } : null
}

// Public endpoint — the unguessable quote UUID is the access token.
// Anonymous customers can't write through RLS, so this runs server-side.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Throttle per IP: legit customers click once; scripts probing UUIDs get cut off
  if (!rateLimit(`quote-approval:${clientIp(req)}`, 10, 60_000)) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 })
  }

  const { id } = await params
  const parsed = await parseBody(req, quoteActionSchema)
  if (!parsed.ok) return parsed.response
  const { action, name } = parsed.data

  const admin = createServiceClient()
  const quote = await fetchQuote(admin, id)

  if (!quote) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (['approved', 'declined', 'converted'].includes(quote.status)) {
    return NextResponse.json({ error: 'Quote already responded to' }, { status: 409 })
  }
  if (quote.valid_until && new Date(quote.valid_until) < new Date()) {
    return NextResponse.json({ error: 'Quote has expired' }, { status: 410 })
  }

  const now = new Date().toISOString()
  const update = action === 'approve'
    ? { status: 'approved', approved_at: now, ...(name ? { approved_by: name } : {}) }
    : { status: 'declined', declined_at: now }

  const { error } = await admin.from('quotes').update(update).eq('id', id)
  if (error) return NextResponse.json({ error: 'Failed to update quote' }, { status: 500 })

  void recordQuoteEvent(
    admin,
    { id: quote.id, org_id: quote.org_id, quote_number: quote.quote_number, status: update.status },
    action === 'approve' ? 'accepted' : 'declined',
    clientIp(req),
    req.headers.get('user-agent'),
  )

  // Phone push to the office team (best-effort). The customer's decision is
  // already saved; a push failure must never surface as a failed approval.
  {
    const q = quote as unknown as QuoteRow
    const c = Array.isArray(q.contacts) ? q.contacts[0] : q.contacts
    const customerName = c ? `${c.first_name} ${c.last_name}`.trim() : 'A customer'
    void notifyQuoteDecision(q.org_id, {
      quoteNumber: q.quote_number,
      customerName,
      total: Number(q.total ?? 0),
      accepted: action === 'approve',
    })
  }

  // Notifications are best-effort — the customer's decision is already saved,
  // so a mail failure must never surface as a failed approval.
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin
  try {
    await notify(admin, quote, action, siteUrl)
  } catch (err) {
    await captureError(err, {
      source: SOURCE, level: 'warning', orgId: quote.org_id,
      context: { stage: 'notify', quoteId: id, action },
    })
  }

  return NextResponse.json({ status: update.status })
}

interface QuoteRow {
  id: string
  quote_number: string
  org_id: string
  total: number
  sent_by: string | null
  contacts: { first_name: string; last_name: string; email: string | null; phone: string | null }
    | { first_name: string; last_name: string; email: string | null; phone: string | null }[] | null
}

async function notify(
  admin: ReturnType<typeof createServiceClient>,
  quote: unknown,
  action: 'approve' | 'decline',
  siteUrl: string,
) {
  const q = quote as QuoteRow
  const contact = Array.isArray(q.contacts) ? q.contacts[0] : q.contacts
  const customerName = contact ? `${contact.first_name} ${contact.last_name}`.trim() : 'A customer'
  const amount = formatCurrencyExact(Number(q.total ?? 0))

  const { data: org } = await admin
    .from('organisations').select('name, email, phone').eq('id', q.org_id).single()
  if (!org) return

  const verb = action === 'approve' ? 'accepted' : 'declined'

  // 1. Internal notification — tell the business straight away.
  if (org.email) {
    const subject = `Quote ${verb}: ${q.quote_number} - ${customerName} (${amount})`
    const details = [
      `Quote: ${q.quote_number}`,
      `Customer: ${customerName}`,
      contact?.email ? `Email: ${contact.email}` : '',
      contact?.phone ? `Phone: ${contact.phone}` : '',
      `Amount: ${amount}`,
    ].filter(Boolean)

    const html = `<html><body style="font-family: Arial, sans-serif; color: #333; line-height: 1.6;">
  <p><strong>${customerName}</strong> has ${verb} quote <strong>${q.quote_number}</strong>.</p>
  <p>${details.map(d => d.replace(/^([^:]+):/, '<strong>$1:</strong>')).join('<br>')}</p>
  ${action === 'approve' ? '<p>The customer has been told you’ll be in touch within 2 business days to arrange a date.</p>' : ''}
</body></html>`
    const text = `${customerName} has ${verb} quote ${q.quote_number}.\n\n${details.join('\n')}${
      action === 'approve' ? '\n\nThe customer has been told you’ll be in touch within 2 business days to arrange a date.' : ''
    }`

    await sendAsOrg(admin, q.org_id, org.email, subject, html, text)
  }

  // 2. Customer confirmation — only on acceptance. Same structure as every
  // other customer email (sendBrandedAsOrg uses the shared shell + signature
  // resolver) — credited to whoever actually sent this quote (quote.sent_by),
  // falling back to whichever Gmail is connected for older quotes with no
  // sender on record.
  if (action === 'approve' && contact?.email) {
    const firstName = contact.first_name?.trim()
    const subject = firstName
      ? `${firstName}, thank you for accepting your quote (${q.quote_number})`
      : `Thank you for accepting your quote (${q.quote_number})`

    const messageHtml = `<p>Hi ${firstName || 'there'},</p>
  <p>Thank you for accepting quote <strong>${q.quote_number}</strong>. We’re delighted to be working with you.</p>
  <p><strong>What happens next:</strong> a member of our team will be in touch within <strong>2 business days</strong> to confirm a date and arrange the details of your service.</p>
  <p>If anything changes in the meantime, or you have any questions, simply reply to this email${org.phone ? ` or call us on ${org.phone}` : ''}.</p>`
    const messageText = `Hi ${firstName || 'there'},

Thank you for accepting quote ${q.quote_number}. We're delighted to be working with you.

What happens next: a member of our team will be in touch within 2 business days to confirm a date and arrange the details of your service.

If anything changes in the meantime, or you have any questions, simply reply to this email${org.phone ? ` or call us on ${org.phone}` : ''}.`

    await sendBrandedAsOrg(admin, q.org_id, contact.email, subject, messageHtml, messageText, `${siteUrl}/salt-air-logo.png`, q.sent_by)
  }
}
