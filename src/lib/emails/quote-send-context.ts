import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import type { EmailShell } from '@/lib/emails/quote-email'
import { recipientFor, ccFor, usesOverride } from '@/lib/recipients'

// Shared loader for the quote-send POST, its draft GET, and the preview POST —
// so all three see identical data and never drift from one another.
export async function loadQuoteSendContext(req: Request, id: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }

  const { data: profile } = await supabase
    .from('users').select('id, org_id, full_name').eq('supabase_auth_id', user.id).single()
  if (!profile) return { error: NextResponse.json({ error: 'Profile not found' }, { status: 404 }) }

  const { data: quote } = await supabase
    .from('quotes')
    .select('id, quote_number, org_id, contact_id, status, line_items, subtotal, tax, total, notes_client, valid_until, deposit_amount, clean_type, clean_frequency, service_address, created_at, contacts!quotes_contact_id_fkey(first_name, last_name, email, address_line1, address_line2, suburb, state, postcode, quote_email, invoice_email, cc_email)')
    .eq('id', id).eq('org_id', profile.org_id).single()
  if (!quote) return { error: NextResponse.json({ error: 'Quote not found' }, { status: 404 }) }

  const contact = Array.isArray(quote.contacts) ? quote.contacts[0] : quote.contacts
  // Quotes may go to a different address than invoices — e.g. a builder's
  // estimator rather than accounts payable. Falls back to contact.email.
  const contactEmail = recipientFor(contact, 'quote')
  if (!contactEmail) return { error: NextResponse.json({ error: 'Contact has no email address' }, { status: 400 }) }

  const { data: org } = await supabase
    .from('organisations').select('name, phone, email, address, abn').eq('id', profile.org_id).single()
  const orgEmail = org?.email
  if (!orgEmail) {
    return { error: NextResponse.json({ error: 'Organisation email not configured. Set it in Settings > Organisation' }, { status: 400 }) }
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin
  const shell: EmailShell = {
    orgName: org?.name ?? 'us', orgEmail, orgPhone: org?.phone ?? null,
    senderName: profile.full_name, logoUrl: `${siteUrl}/salt-air-logo.png`,
  }
  return {
    supabase, profile, quote, contact, org, orgEmail, siteUrl, shell,
    approvalUrl: `${siteUrl}/quote-approval/${quote.id}`,
    firstName: contact?.first_name?.trim() as string | undefined,
    contactEmail,
    standingCc: ccFor(contact),
    recipientIsOverride: usesOverride(contact, 'quote'),
  }
}
