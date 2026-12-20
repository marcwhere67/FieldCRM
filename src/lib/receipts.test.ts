import { describe, it, expect } from 'vitest'
import { resolveReceiptTarget, receiptRecipient } from './receipts'

const client = {
  email: 'anthony@example.com',
  invoice_email: null,
  cc_email: null,
}

describe('resolveReceiptTarget — ordinary invoice', () => {
  it('sends the receipt to the contact who paid', () => {
    const t = resolveReceiptTarget({ isTac: false, contact: client, tacInvoiceEmail: null })
    expect(t).toEqual({ kind: 'contact', to: 'anthony@example.com', label: 'anthony@example.com' })
  })

  it('follows the per-document invoice override, so a builder gets it at accounts', () => {
    const t = resolveReceiptTarget({
      isTac: false,
      contact: { ...client, invoice_email: 'accounts@builder.com.au' },
      tacInvoiceEmail: null,
    })
    expect(receiptRecipient(t)).toBe('accounts@builder.com.au')
  })

  it('is "none", not an error, when the contact has no address at all', () => {
    const t = resolveReceiptTarget({ isTac: false, contact: { email: null }, tacInvoiceEmail: null })
    expect(t.kind).toBe('none')
    expect(receiptRecipient(t)).toBeNull()
  })

  it('treats a whitespace-only address as absent', () => {
    const t = resolveReceiptTarget({ isTac: false, contact: { email: '   ' }, tacInvoiceEmail: null })
    expect(t.kind).toBe('none')
  })

  it('ignores the TAC address on a non-TAC invoice', () => {
    const t = resolveReceiptTarget({
      isTac: false, contact: client, tacInvoiceEmail: 'invoices@tac.vic.gov.au',
    })
    expect(receiptRecipient(t)).toBe('anthony@example.com')
  })
})

describe('resolveReceiptTarget — TAC invoice', () => {
  it('sends the receipt to the TAC, because the TAC paid', () => {
    const t = resolveReceiptTarget({
      isTac: true, contact: client, tacInvoiceEmail: 'invoices@tac.vic.gov.au',
    })
    expect(t.kind).toBe('tac')
    expect(receiptRecipient(t)).toBe('invoices@tac.vic.gov.au')
  })

  // The whole point of this module: the contact on a TAC invoice is the injured
  // person, not the payer. A receipt in their name would be false, and it
  // carries their claim number.
  it('never falls back to the client when the TAC address is missing', () => {
    const t = resolveReceiptTarget({ isTac: true, contact: client, tacInvoiceEmail: null })
    expect(t.kind).toBe('blocked')
    expect(receiptRecipient(t)).toBeNull()
  })

  it('never falls back to the client when the TAC address is blank', () => {
    const t = resolveReceiptTarget({ isTac: true, contact: client, tacInvoiceEmail: '   ' })
    expect(t.kind).toBe('blocked')
    expect(receiptRecipient(t)).toBeNull()
  })

  it('blocks a wrong-domain address rather than trusting it', () => {
    const t = resolveReceiptTarget({
      isTac: true, contact: client, tacInvoiceEmail: 'invoices@tac.vic.gov.uk',
    })
    expect(t.kind).toBe('blocked')
    expect(receiptRecipient(t)).toBeNull()
    if (t.kind === 'blocked') expect(t.reason).toContain('tac.vic.gov.au')
  })

  it('blocks a lookalike domain that merely contains tac.vic.gov.au', () => {
    const t = resolveReceiptTarget({
      isTac: true, contact: client, tacInvoiceEmail: 'invoices@tac.vic.gov.au.evil.com',
    })
    expect(t.kind).toBe('blocked')
  })

  it('ignores the per-document invoice override on a TAC invoice', () => {
    const t = resolveReceiptTarget({
      isTac: true,
      contact: { ...client, invoice_email: 'accounts@builder.com.au' },
      tacInvoiceEmail: 'invoices@tac.vic.gov.au',
    })
    expect(receiptRecipient(t)).toBe('invoices@tac.vic.gov.au')
  })

  it('still sends to the TAC when the client has no email of their own', () => {
    const t = resolveReceiptTarget({
      isTac: true, contact: { email: null }, tacInvoiceEmail: 'invoices@tac.vic.gov.au',
    })
    expect(receiptRecipient(t)).toBe('invoices@tac.vic.gov.au')
  })

  it('normalises the TAC address to lower case', () => {
    const t = resolveReceiptTarget({
      isTac: true, contact: client, tacInvoiceEmail: '  Invoices@TAC.vic.gov.au ',
    })
    expect(receiptRecipient(t)).toBe('invoices@tac.vic.gov.au')
  })
})
