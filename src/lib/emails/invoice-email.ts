import { formatCurrencyExact } from '@/lib/format'
import { paragraphsHtml, shellHtml, signoffText, amountPanel, type EmailShell } from '@/lib/emails/shell'

// Invoice + receipt emails. Same model as quote-email.ts: the editable part is
// the plain-text `message`; the branded shell, amount-due line, bank-transfer
// block and sign-off are fixed and added at send time.

export type { EmailShell }

// ---------------- Invoice ----------------

/**
 * `site` names the job when the work wasn't at the client's own address — with
 * a builder every invoice otherwise reads identically, and they can't match it
 * to a job without opening the PDF.
 */
export function defaultInvoiceSubject(orgName: string, invoiceNumber: string | null, site?: string | null): string {
  const suffix = invoiceNumber ? ` (${invoiceNumber})` : ''
  const where = site?.trim() ? ` — ${site.trim()}` : ''
  return `Your invoice from ${orgName}${suffix}${where}`
}

export function defaultInvoiceMessage(firstName: string | undefined, orgName: string): string {
  return `Hi ${firstName || 'there'},\n\nThank you for choosing ${orgName}. Please find your invoice for the completed work attached.`
}

export function buildInvoiceEmail(opts: {
  message: string
  shell: EmailShell
  balanceDue: number
  dueText: string | null
  bankHtml: string
  bankText: string
}): { html: string; text: string } {
  const { message, shell, balanceDue, dueText, bankHtml, bankText } = opts
  const balanceFormatted = formatCurrencyExact(balanceDue)
  const amountLine = amountPanel(dueText ? `Amount due · ${dueText}` : 'Amount due', balanceFormatted, { color: '#2C3E50' })
  const closing = `<p style="margin:0 0 16px;">Please use your invoice number as the payment reference. If you have any questions, feel free to call or reply to this email.</p>`

  const html = shellHtml(shell, `${paragraphsHtml(message)}\n    ${amountLine}\n    ${bankHtml}\n    ${closing}`)
  const text = `${message.trim()}\n\nAmount due: ${balanceFormatted}${dueText ? `\nDue: ${dueText}` : ''}\n${bankText}\n\nPlease use your invoice number as the payment reference. If you have any questions, feel free to call or reply to this email.\n\n${signoffText(shell)}`
  return { html, text }
}

// ---------------- Receipt (sent when a payment is recorded) ----------------

export function defaultReceiptSubject(orgName: string, receiptNumber: string): string {
  return `Receipt ${receiptNumber} from ${orgName}`
}

// Receipt-number is assigned by the DB trigger on insert, so it's unknown when
// this default is shown in the Record Payment modal — the number lives on the
// attached PDF instead, so the prose just says "your receipt is attached".
export function defaultReceiptMessage(opts: {
  firstName: string | undefined
  paidLine: string
  invoiceNumber: string
}): string {
  const { firstName, paidLine, invoiceNumber } = opts
  return `Hi ${firstName || 'there'},\n\nThank you — we've received your payment of ${paidLine} for invoice ${invoiceNumber}. Your receipt is attached.`
}

// ---------------- Receipt for a TAC payment (SPEC.md §9) ----------------
//
// The payer is the TAC, not the client, so none of the customer-facing receipt
// prose fits: there is no first name to greet, no "thank you for your payment"
// owed to someone who did not pay, and no review to ask an insurer for. The
// claim number goes in the subject so TAC can file it against the claim.

export function defaultTacReceiptSubject(
  orgName: string,
  receiptNumber: string,
  claimNumber?: string | null,
): string {
  const claim = claimNumber?.trim() ? ` — claim ${claimNumber.trim()}` : ''
  return `Receipt ${receiptNumber} from ${orgName}${claim}`
}

export function defaultTacReceiptMessage(opts: {
  paidLine: string
  invoiceNumber: string
  clientName?: string | null
  claimNumber?: string | null
}): string {
  const { paidLine, invoiceNumber, clientName, claimNumber } = opts
  const who = [
    clientName?.trim() || null,
    claimNumber?.trim() ? `claim ${claimNumber.trim()}` : null,
  ].filter(Boolean).join(' — ')
  const forLine = who ? ` for ${who}` : ''
  return `Payment of ${paidLine} has been received for invoice ${invoiceNumber}${forLine}.\n\nThe receipt is attached for your records. No action is required.`
}

export function buildReceiptEmail(opts: {
  message: string
  shell: EmailShell
  balanceHtml: string
  balanceText: string
  reviewUrl?: string | null
}): { html: string; text: string } {
  const { message, shell, balanceHtml, balanceText, reviewUrl } = opts
  // Review CTA — asking right after payment (peak goodwill) compounds into leads.
  const reviewHtml = reviewUrl
    ? `\n    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px"><tr><td style="background:#eef4f0;border:1px solid #cfe0d6;border-radius:4px;padding:14px 18px">
         <p style="margin:0 0 8px;color:#3f6b57;font-size:14px;font-weight:bold">How did we do?</p>
         <p style="margin:0 0 10px;color:#3f6b57;font-size:13px">If you were happy with the service, a quick review means the world to a local business — it only takes 30 seconds.</p>
         <a href="${reviewUrl}" style="display:inline-block;background:#76A58F;color:#fff;text-decoration:none;padding:9px 18px;font-size:13px;border-radius:3px">Leave a review ★</a>
       </td></tr></table>`
    : ''
  const reviewText = reviewUrl
    ? `\n\nHow did we do? If you were happy with the service, a quick review means the world — it only takes 30 seconds: ${reviewUrl}`
    : ''
  const html = shellHtml(shell, `${paragraphsHtml(message)}\n    ${balanceHtml}${reviewHtml}`)
  const text = `${message.trim()}\n${balanceText}${reviewText}\n\n${signoffText(shell)}`
  return { html, text }
}
