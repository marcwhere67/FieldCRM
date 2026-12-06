// Automated overdue-invoice reminders. Run daily from the cron tick: finds
// sent/partial invoices past their due date, emails the customer a polite
// branded reminder (via the org's connected Gmail), and records last_reminder_at
// so the first reminder goes out the day after due, then weekly — never daily.
// Best-effort throughout: a send failure for one invoice never blocks the rest.
import type { SupabaseClient } from '@supabase/supabase-js'
import { getGmailAccessToken, sendEmailViaGmail } from '@/lib/gmail'
import { buildInvoiceEmail, type EmailShell } from '@/lib/emails/invoice-email'
import { formatCurrencyExact, formatDate, melbourneDateOnly } from '@/lib/format'
import { captureError } from '@/lib/monitor'

const REMINDER_INTERVAL_DAYS = 7

interface OrgSender {
  name: string
  email: string
  token: string
  bankHtml: string
  bankText: string
}

export async function sendOverdueReminders(supabase: SupabaseClient): Promise<{ sent: number; skipped: number }> {
  const today = melbourneDateOnly()
  const reminderCutoff = new Date(Date.now() - REMINDER_INTERVAL_DAYS * 86400000).toISOString()

  const { data: invoices } = await supabase
    .from('invoices')
    .select('id, invoice_number, org_id, total, amount_paid, deposit_credit, due_date, last_reminder_at, contacts!invoices_contact_id_fkey(first_name, email)')
    .in('status', ['sent', 'partial'])
    // TAC invoices are paid by the insurer, not the contact (SPEC §9). The
    // contact here is the injured client, who must never be chased for money
    // TAC owes. Matches the invoices_overdue_idx predicate, so this stays
    // index-only.
    .eq('is_tac', false)
    .not('due_date', 'is', null)
    .lt('due_date', today)
    .or(`last_reminder_at.is.null,last_reminder_at.lt.${reminderCutoff}`)
    .limit(100)

  if (!invoices || invoices.length === 0) return { sent: 0, skipped: 0 }

  const orgCache = new Map<string, OrgSender | null>()
  let sent = 0
  let skipped = 0

  for (const inv of invoices) {
    const contact = Array.isArray(inv.contacts) ? inv.contacts[0] : inv.contacts
    const amountDue = Number(inv.total) - Number(inv.deposit_credit ?? 0) - Number(inv.amount_paid ?? 0)
    if (!contact?.email || amountDue <= 0.005) { skipped++; continue }

    let org = orgCache.get(inv.org_id)
    if (org === undefined) {
      org = await loadOrgSender(supabase, inv.org_id)
      orgCache.set(inv.org_id, org)
    }
    if (!org) { skipped++; continue }

    const firstName = contact.first_name?.trim() || 'there'
    const daysOverdue = Math.max(1, Math.floor((Date.now() - new Date(inv.due_date).getTime()) / 86400000))
    const message = `Hi ${firstName},\n\nA friendly reminder that invoice ${inv.invoice_number} is now overdue — it was due on ${formatDate(inv.due_date)} (${daysOverdue} day${daysOverdue > 1 ? 's' : ''} ago). The amount still outstanding is ${formatCurrencyExact(amountDue)}.\n\nWhen you have a moment, please arrange payment using the details below. If you've already paid, thank you — please disregard this reminder.`
    const shell: EmailShell = { orgName: org.name, orgEmail: org.email, orgPhone: null, senderName: org.name, logoUrl: '' }
    const { html, text } = buildInvoiceEmail({
      message, shell, balanceDue: amountDue, dueText: formatDate(inv.due_date), bankHtml: org.bankHtml, bankText: org.bankText,
    })
    const from = `"${org.name.replace(/"/g, '')}" <${org.email}>`
    const subject = `Reminder: invoice ${inv.invoice_number} is overdue`

    try {
      await sendEmailViaGmail(org.token, from, contact.email, subject, html, text)
      await supabase.from('invoices').update({ last_reminder_at: new Date().toISOString() }).eq('id', inv.id)
      sent++
    } catch (err) {
      await captureError(err, { source: 'lib/overdue-reminders', level: 'warning', orgId: inv.org_id, context: { invoiceId: inv.id } })
      skipped++
    }
  }

  return { sent, skipped }
}

// Loads an org's sender context once (email, Gmail token, bank-transfer block).
// Returns null if the org can't send (no email / no connected Gmail).
async function loadOrgSender(supabase: SupabaseClient, orgId: string): Promise<OrgSender | null> {
  const { data: org } = await supabase
    .from('organisations')
    .select('name, email, bank_account_name, bank_bsb, bank_account_number, bank_payid, payment_instructions')
    .eq('id', orgId).single()
  if (!org?.email) return null

  const { data: connected } = await supabase
    .from('gmail_sync_state').select('user_id').eq('org_id', orgId).limit(1).maybeSingle()
  if (!connected?.user_id) return null
  const token = await getGmailAccessToken(orgId, connected.user_id).catch(() => null)
  if (!token) return null

  const hasBank = org.bank_bsb || org.bank_account_number || org.bank_payid
  const bankHtml = hasBank
    ? `<p style="background:#F5F0EB;padding:12px 16px;border-radius:4px;"><strong>Pay by bank transfer</strong><br>${org.bank_account_name ? `${org.bank_account_name}<br>` : ''}${org.bank_bsb ? `BSB: ${org.bank_bsb} &nbsp; ` : ''}${org.bank_account_number ? `Acc: ${org.bank_account_number}` : ''}${org.bank_payid ? `<br>PayID: ${org.bank_payid}` : ''}${org.payment_instructions ? `<br>${org.payment_instructions}` : ''}</p>`
    : ''
  const bankText = hasBank
    ? `\nPay by bank transfer:\n${org.bank_account_name ? org.bank_account_name + '\n' : ''}${org.bank_bsb ? 'BSB: ' + org.bank_bsb + '  ' : ''}${org.bank_account_number ? 'Acc: ' + org.bank_account_number : ''}${org.bank_payid ? '\nPayID: ' + org.bank_payid : ''}${org.payment_instructions ? '\n' + org.payment_instructions : ''}\n`
    : ''

  return { name: org.name ?? 'us', email: org.email, token, bankHtml, bankText }
}
