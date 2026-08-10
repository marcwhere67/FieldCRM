import { describe, it, expect } from 'vitest'
import { logCleanSchema } from '@/lib/validation/job'

const CONTACT = '11111111-1111-4111-8111-111111111111'
const valid = { contact_id: CONTACT, service_date: '2026-08-10', rate: 120 }

describe('logCleanSchema', () => {
  it('accepts a well-formed clean', () => {
    const r = logCleanSchema.safeParse(valid)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.rate).toBe(120)
  })

  it('accepts a rate typed into a number input as a string', () => {
    // `<input type="number">` state is a string — "120.50" must survive.
    const r = logCleanSchema.safeParse({ ...valid, rate: '120.50' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.rate).toBe(120.5)
  })

  it('rejects a zero rate', () => {
    // A $0 turnover would silently email the client a $0 invoice.
    expect(logCleanSchema.safeParse({ ...valid, rate: 0 }).success).toBe(false)
  })

  it('rejects a negative rate', () => {
    expect(logCleanSchema.safeParse({ ...valid, rate: -50 }).success).toBe(false)
  })

  it('rejects a non-numeric rate', () => {
    expect(logCleanSchema.safeParse({ ...valid, rate: 'free' }).success).toBe(false)
  })

  it('rejects a missing rate', () => {
    expect(logCleanSchema.safeParse({ contact_id: CONTACT, service_date: '2026-08-10' }).success).toBe(false)
  })

  it('rejects a date that does not exist', () => {
    expect(logCleanSchema.safeParse({ ...valid, service_date: '2026-02-31' }).success).toBe(false)
  })

  it('rejects a malformed date', () => {
    expect(logCleanSchema.safeParse({ ...valid, service_date: '10/08/2026' }).success).toBe(false)
  })

  it('rejects a non-uuid contact', () => {
    expect(logCleanSchema.safeParse({ ...valid, contact_id: 'abc' }).success).toBe(false)
  })

  it('defaults invoice_now and remember_rate to true', () => {
    const r = logCleanSchema.safeParse(valid)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.invoice_now).toBe(true)
      expect(r.data.remember_rate).toBe(true)
    }
  })

  it('honours invoice_now when explicitly disabled', () => {
    const r = logCleanSchema.safeParse({ ...valid, invoice_now: false })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.invoice_now).toBe(false)
  })

  it('normalises a blank description to null', () => {
    const r = logCleanSchema.safeParse({ ...valid, description: '   ' })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.description).toBeNull()
  })

  it('strips fields it does not own (mass assignment)', () => {
    const r = logCleanSchema.safeParse({ ...valid, org_id: 'other-org', status: 'paid' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data).not.toHaveProperty('org_id')
      expect(r.data).not.toHaveProperty('status')
    }
  })
})
