import { describe, it, expect } from 'vitest'
import { recipientFor, ccFor, usesOverride } from './recipients'

const PLAIN = { email: 'bob@builder.com.au' }
const SPLIT = {
  email: 'bob@builder.com.au',
  quote_email: 'estimating@builder.com.au',
  invoice_email: 'accounts@builder.com.au',
  cc_email: 'bob@builder.com.au',
}

describe('recipientFor', () => {
  it('uses the main email when there are no overrides', () => {
    expect(recipientFor(PLAIN, 'quote')).toBe('bob@builder.com.au')
    expect(recipientFor(PLAIN, 'invoice')).toBe('bob@builder.com.au')
  })

  it('routes quotes and invoices to different people when set', () => {
    expect(recipientFor(SPLIT, 'quote')).toBe('estimating@builder.com.au')
    expect(recipientFor(SPLIT, 'invoice')).toBe('accounts@builder.com.au')
  })

  it('treats a blank override as not set', () => {
    expect(recipientFor({ ...PLAIN, invoice_email: '   ' }, 'invoice')).toBe('bob@builder.com.au')
  })

  it('falls back per document type independently', () => {
    const quotesOnly = { email: 'bob@builder.com.au', quote_email: 'estimating@builder.com.au' }
    expect(recipientFor(quotesOnly, 'quote')).toBe('estimating@builder.com.au')
    expect(recipientFor(quotesOnly, 'invoice')).toBe('bob@builder.com.au')
  })

  it('returns null when the contact has no address at all', () => {
    expect(recipientFor({ email: null }, 'invoice')).toBeNull()
    expect(recipientFor(null, 'quote')).toBeNull()
  })
})

describe('ccFor', () => {
  it('returns the standing CC when nothing is typed', () => {
    expect(ccFor(SPLIT)).toBe('bob@builder.com.au')
  })

  it('merges the standing CC with what was typed at send time', () => {
    expect(ccFor(SPLIT, 'pm@builder.com.au')).toBe('bob@builder.com.au, pm@builder.com.au')
  })

  it('de-duplicates, ignoring case and spacing', () => {
    expect(ccFor(SPLIT, ' BOB@builder.com.au ')).toBe('bob@builder.com.au')
  })

  it('is undefined rather than an empty string when there is no CC', () => {
    expect(ccFor(PLAIN)).toBeUndefined()
    expect(ccFor(PLAIN, '  ')).toBeUndefined()
  })

  it('splits a multi-address standing CC', () => {
    expect(ccFor({ cc_email: 'a@x.com, b@x.com' })).toBe('a@x.com, b@x.com')
  })
})

describe('usesOverride', () => {
  it('is true only when the document goes somewhere other than the main email', () => {
    expect(usesOverride(SPLIT, 'invoice')).toBe(true)
    expect(usesOverride(PLAIN, 'invoice')).toBe(false)
  })

  it('is false when the override merely repeats the main email', () => {
    expect(usesOverride({ email: 'a@x.com', quote_email: 'a@x.com' }, 'quote')).toBe(false)
  })
})
