import { describe, it, expect } from 'vitest'
import { defaultQuoteSubject, defaultBatchSubject } from '@/lib/emails/quote-email'
import {
  defaultInvoiceSubject, defaultReceiptSubject,
  defaultTacReceiptSubject, defaultTacReceiptMessage,
} from '@/lib/emails/invoice-email'

// Subject lines are customer-facing and easy to regress when the send routes
// are refactored, so they're pinned here. Convention (set 2026-08-10): no
// recipient first name in any subject; document number on invoices/receipts
// only, since it doubles as the payment reference.

describe('defaultQuoteSubject', () => {
  it('omits the recipient name and the quote number', () => {
    expect(defaultQuoteSubject('Salt Air Cleaning')).toBe('Your quote from Salt Air Cleaning')
  })
})

describe('defaultBatchSubject', () => {
  it('omits the recipient name', () => {
    expect(defaultBatchSubject('Salt Air Cleaning')).toBe('Your cleaning quotes from Salt Air Cleaning')
  })
})

describe('defaultInvoiceSubject', () => {
  it('keeps the invoice number as the payment reference', () => {
    expect(defaultInvoiceSubject('Salt Air Cleaning', 'INV-0130')).toBe('Your invoice from Salt Air Cleaning (INV-0130)')
  })

  it('drops the suffix when the number has not been assigned yet', () => {
    expect(defaultInvoiceSubject('Salt Air Cleaning', null)).toBe('Your invoice from Salt Air Cleaning')
  })
})

describe('defaultReceiptSubject', () => {
  it('leads with the receipt number', () => {
    expect(defaultReceiptSubject('Salt Air Cleaning', 'RCT-0004')).toBe('Receipt RCT-0004 from Salt Air Cleaning')
  })
})

describe('document subjects name the site when it is not the client\'s own address', () => {
  it('appends the site to an invoice subject', () => {
    expect(defaultInvoiceSubject('Salt Air Cleaning', 'INV-0130', '14 Rehab Court, Inverloch'))
      .toBe('Your invoice from Salt Air Cleaning (INV-0130) — 14 Rehab Court, Inverloch')
  })

  it('appends the site to a quote subject', () => {
    expect(defaultQuoteSubject('Salt Air Cleaning', 'Lot 12, Cowes'))
      .toBe('Your quote from Salt Air Cleaning — Lot 12, Cowes')
  })

  it('is unchanged when there is no separate site', () => {
    expect(defaultQuoteSubject('Salt Air Cleaning', null)).toBe('Your quote from Salt Air Cleaning')
    expect(defaultInvoiceSubject('Salt Air Cleaning', 'INV-0130', '  '))
      .toBe('Your invoice from Salt Air Cleaning (INV-0130)')
  })
})

// TAC receipts (SPEC.md §9). The payer is the insurer, so the prose must not
// greet or thank the client — they paid nothing. The claim number goes in the
// subject so TAC can file the receipt against the claim.
describe('defaultTacReceiptSubject', () => {
  it('carries the claim number', () => {
    expect(defaultTacReceiptSubject('Salt Air Cleaning', 'R-0042', '1234567'))
      .toBe('Receipt R-0042 from Salt Air Cleaning — claim 1234567')
  })

  it('drops the claim segment when there is no claim number', () => {
    expect(defaultTacReceiptSubject('Salt Air Cleaning', 'R-0042', null))
      .toBe('Receipt R-0042 from Salt Air Cleaning')
    expect(defaultTacReceiptSubject('Salt Air Cleaning', 'R-0042', '  '))
      .toBe('Receipt R-0042 from Salt Air Cleaning')
  })
})

describe('defaultTacReceiptMessage', () => {
  const msg = defaultTacReceiptMessage({
    paidLine: '$94.76', invoiceNumber: 'INV-0101',
    clientName: 'Anthony Wake', claimNumber: '1234567',
  })

  it('never greets or thanks the client, who did not pay', () => {
    expect(msg).not.toMatch(/^Hi /)
    expect(msg).not.toContain('your payment')
    expect(msg).not.toContain('Thank you')
  })

  it('names the claim the payment belongs to', () => {
    expect(msg).toContain('$94.76')
    expect(msg).toContain('INV-0101')
    expect(msg).toContain('Anthony Wake — claim 1234567')
  })

  it('reads cleanly with no client details to quote', () => {
    const bare = defaultTacReceiptMessage({ paidLine: '$10.00', invoiceNumber: 'INV-1' })
    expect(bare).toContain('received for invoice INV-1.')
    expect(bare).not.toContain(' for .')
    expect(bare).not.toContain('—')
  })
})
