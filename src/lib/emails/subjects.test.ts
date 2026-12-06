import { describe, it, expect } from 'vitest'
import { defaultQuoteSubject, defaultBatchSubject } from '@/lib/emails/quote-email'
import { defaultInvoiceSubject, defaultReceiptSubject } from '@/lib/emails/invoice-email'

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
