import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { formatDate } from '@/lib/format'
import { recipientFor, ccFor, usesOverride } from '@/lib/recipients'
import type { EmailShell } from '@/lib/emails/invoice-email'

// Shared loader for the invoice-send POST, its draft GET, and the preview
// POST — so all three see identical data and never drift from one another.
// `finalizeNumber` assigns the invoice's number if it doesn't have one yet --
// only the actual send should do this; drafting/previewing must never burn a
// number, or a never-sent preview would leave a gap in the sequence.
export async function loadInvoiceSendContext(req: Request, id: string, finalizeNumber: boolean) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }

  const { data: profile } = await supabase
    .from('users').select('id, org_id, full_name').eq('supabase_auth_id', user.id).single()
  if (!profile) return { error: NextResponse.json({ error: 'Profile not found' }, { status: 404 }) }

  const { data: invoice } = await supabase
    .from('invoices')
    .select('id, invoice_number, org_id, contact_id, status, line_items, subtotal, tax, total, notes, deposit_credit, service_address, due_date, created_at, stripe_payment_link, is_tac, tac_purchase_order, tac_snapshot, contacts!invoices_contact_id_fkey(first_name, last_name, email, address_line1, address_line2, suburb, state, postcode, tac_claim_number, date_of_birth, tac_date_of_accident, quote_email, invoice_email, cc_email), jobs!invoices_job_id_fkey(scheduled_start, actual_start)')
    .eq('id', id).eq('org_id', profile.org_id).single()
  if (!invoice) return { error: NextResponse.json({ error: 'Invoice not found' }, { status: 404 }) }

  if (finalizeNumber && !invoice.invoice_number) {
    const { data: number, error: numberError } = await supabase.rpc('finalize_invoice_number', { p_invoice_id: id })
    if (numberError || !number) {
      return { error: NextResponse.json({ error: 'Could not assign an invoice number' }, { status: 500 }) }
    }
    invoice.invoice_number = number
  }

  const contact = Array.isArray(invoice.contacts) ? invoice.contacts[0] : invoice.contacts
  // Invoices may go to a different address than quotes — e.g. a builder's
  // accounts payable rather than the site manager. Falls back to contact.email.
  const contactEmail = recipientFor(contact, 'invoice')
  // A TAC invoice is emailed to the insurer, so the client's own email is
  // irrelevant — and an injured client often has none on file (SPEC §9).
  // Requiring one here would block TAC invoices for no reason.
  if (!contactEmail && !invoice.is_tac) {
    return { error: NextResponse.json({ error: 'Contact has no email address' }, { status: 400 }) }
  }

  const { data: org } = await supabase
    .from('organisations')
    .select('name, phone, email, address, abn, bank_account_name, bank_bsb, bank_account_number, bank_payid, payment_instructions, bank_name, provider_name, provider_type, provider_medicare_stem, tac_invoice_email')
    .eq('id', profile.org_id).single()
  const orgEmail = org?.email
  if (!orgEmail) {
    return { error: NextResponse.json({ error: 'Organisation email not configured. Set it in Settings > Organisation' }, { status: 400 }) }
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin
  const shell: EmailShell = {
    orgName: org?.name ?? 'us', orgEmail, orgPhone: org?.phone ?? null,
    senderName: profile.full_name, logoUrl: `${siteUrl}/salt-air-logo.png`,
  }
  const balanceDue = Number(invoice.total) - Number(invoice.deposit_credit ?? 0)
  const dueText = invoice.due_date ? formatDate(invoice.due_date) : null

  // Bank transfer block (only if bank details are configured).
  const hasBank = org?.bank_bsb || org?.bank_account_number || org?.bank_payid
  const bankHtml = hasBank
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">
         <tr><td style="background-color:#F5F0EB;border-left:3px solid #2C3E50;padding:14px 20px;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1C2A35;line-height:1.7;">
           <p style="margin:0 0 4px;color:#2C3E50;font-size:10px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;">Pay by bank transfer</p>
           ${org?.bank_account_name ? `${org.bank_account_name}<br>` : ''}
           ${org?.bank_bsb ? `BSB: ${org.bank_bsb} &nbsp; ` : ''}${org?.bank_account_number ? `Acc: ${org.bank_account_number}` : ''}
           ${org?.bank_payid ? `<br>PayID: ${org.bank_payid}` : ''}
           <br>Reference: <strong>${invoice.invoice_number ?? ''}</strong>
           ${org?.payment_instructions ? `<br>${org.payment_instructions}` : ''}
         </td></tr>
       </table>`
    : ''
  const bankText = hasBank
    ? `\nPay by bank transfer:\n${org?.bank_account_name ? org.bank_account_name + '\n' : ''}${org?.bank_bsb ? 'BSB: ' + org.bank_bsb + '  ' : ''}${org?.bank_account_number ? 'Acc: ' + org.bank_account_number : ''}${org?.bank_payid ? '\nPayID: ' + org.bank_payid : ''}\nReference: ${invoice.invoice_number ?? ''}${org?.payment_instructions ? '\n' + org.payment_instructions : ''}\n`
    : ''

  return {
    supabase, profile, invoice, contact, org, orgEmail, contactEmail, shell,
    standingCc: ccFor(contact),
    recipientIsOverride: usesOverride(contact, 'invoice'),
    balanceDue, dueText, bankHtml, bankText,
    firstName: contact?.first_name?.trim() as string | undefined,
  }
}
