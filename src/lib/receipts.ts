// Where a payment receipt goes (2026-12-20).
//
// On an ordinary invoice the customer paid, so the receipt goes back to the
// customer — at the same address the invoice went to, so a builder who routes
// invoices to accounts payable gets the receipt there too (recipients.ts).
//
// On a TAC invoice (SPEC.md §9) the payer is the TAC, not the client. The
// injured person named on `invoices.contact_id` never paid anything, and the
// receipt carries their claim number, so emailing it to them would be both
// wrong on its face and a disclosure. A TAC receipt therefore goes to the org's
// TAC invoice address and nowhere else: if that address is missing or isn't a
// tac.vic.gov.au one, the receipt is BLOCKED, never redirected to the client.

import { recipientFor, type RecipientFields } from './recipients'
import { isTacDomain, TAC_EMAIL_DOMAIN } from './validation/tac'

export type ReceiptTarget =
  /** Ordinary invoice — the customer who paid. */
  | { kind: 'contact'; to: string; label: string }
  /** TAC invoice — the insurer that paid. */
  | { kind: 'tac'; to: string; label: string }
  /** Nobody to send to, and nothing wrong with that (contact has no email). */
  | { kind: 'none'; reason: string }
  /** A TAC receipt that must not be sent to the address configured. */
  | { kind: 'blocked'; reason: string }

export function resolveReceiptTarget(opts: {
  isTac: boolean | null | undefined
  contact: RecipientFields | null | undefined
  tacInvoiceEmail: string | null | undefined
}): ReceiptTarget {
  const { isTac, contact, tacInvoiceEmail } = opts

  if (isTac) {
    const to = (tacInvoiceEmail ?? '').trim().toLowerCase()
    if (to === '') {
      return {
        kind: 'blocked',
        reason: 'No TAC invoice address is set. Add it in Settings → Business → TAC Invoicing.',
      }
    }
    if (!isTacDomain(to)) {
      return {
        kind: 'blocked',
        reason: `The TAC invoice address must end in @${TAC_EMAIL_DOMAIN}. A receipt carries the client's claim number, so it is not sent anywhere else.`,
      }
    }
    return { kind: 'tac', to, label: 'TAC (the payer) — not the client' }
  }

  const to = recipientFor(contact, 'invoice')
  if (!to) return { kind: 'none', reason: 'This contact has no email address.' }
  return { kind: 'contact', to, label: to }
}

/** The address to send to, or null when the receipt must not be emailed. */
export function receiptRecipient(target: ReceiptTarget): string | null {
  return target.kind === 'contact' || target.kind === 'tac' ? target.to : null
}
