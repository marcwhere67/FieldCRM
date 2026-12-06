import { describe, it, expect } from 'vitest'
import {
  tacItemSchema,
  tacClientDetailsSchema,
  validateTacInvoice,
  TAC_PAYER,
  type TacInvoiceInput,
} from './tac'
import { zLineItem } from './common'

const TOMORROW = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)

describe('tacItemSchema', () => {
  it('defaults a new item to gst_free hours, active', () => {
    const r = tacItemSchema.parse({
      code: 'HH-FIXTURE',
      description: 'Household help — domestic assistance',
      rate: 68.5,
    })
    expect(r).toMatchObject({ unit: 'hours', tax_treatment: 'gst_free', active: true })
  })

  it('accepts the numeric strings a number input sends', () => {
    expect(tacItemSchema.parse({ code: 'A1', description: 'd', rate: '68.50' }).rate).toBe(68.5)
  })

  it('rejects sub-cent rates and negative rates', () => {
    expect(tacItemSchema.safeParse({ code: 'A1', description: 'd', rate: 10.999 }).success).toBe(false)
    expect(tacItemSchema.safeParse({ code: 'A1', description: 'd', rate: -1 }).success).toBe(false)
  })

  it('rejects a blank code or description', () => {
    expect(tacItemSchema.safeParse({ code: '  ', description: 'd', rate: 1 }).success).toBe(false)
    expect(tacItemSchema.safeParse({ code: 'A1', description: '', rate: 1 }).success).toBe(false)
  })

  it('rejects a unit or tax treatment outside the DB CHECK constraints', () => {
    expect(tacItemSchema.safeParse({ code: 'A1', description: 'd', rate: 1, unit: 'each' }).success).toBe(false)
    expect(
      tacItemSchema.safeParse({ code: 'A1', description: 'd', rate: 1, tax_treatment: 'free' }).success,
    ).toBe(false)
  })
})

describe('tacClientDetailsSchema', () => {
  it('treats blank and null alike as not set', () => {
    const r = tacClientDetailsSchema.parse({ tac_claim_number: '', date_of_birth: '', tac_date_of_accident: null })
    expect(r).toMatchObject({ date_of_birth: null, tac_date_of_accident: null })
  })

  it('rejects a future date of birth', () => {
    expect(tacClientDetailsSchema.safeParse({ date_of_birth: TOMORROW }).success).toBe(false)
  })

  it('rejects a date that does not exist', () => {
    expect(tacClientDetailsSchema.safeParse({ date_of_birth: '1980-02-31' }).success).toBe(false)
  })

  it('rejects an accident dated before the client was born', () => {
    const r = tacClientDetailsSchema.safeParse({
      date_of_birth: '1980-05-01',
      tac_date_of_accident: '1979-01-01',
    })
    expect(r.success).toBe(false)
  })

  it('accepts a valid claim', () => {
    const r = tacClientDetailsSchema.parse({
      tac_claim_number: '2024-123456',
      date_of_birth: '1980-05-01',
      tac_date_of_accident: '2024-03-02',
    })
    expect(r.tac_claim_number).toBe('2024-123456')
  })
})

describe('zLineItem carries the TAC keys', () => {
  // z.object strips unknown keys, so without the declarations in common.ts the
  // TAC fields would be silently dropped on the way to the DB.
  it('preserves tac_code, duration_hours and service_date', () => {
    const r = zLineItem.parse({
      description: 'Household help — domestic assistance',
      quantity: 1,
      unit_price: 68.5,
      tac_code: 'HH-FIXTURE',
      duration_hours: '2.5',
      service_date: '2026-12-01',
    })
    expect(r).toMatchObject({ tac_code: 'HH-FIXTURE', duration_hours: 2.5, service_date: '2026-12-01' })
  })

  it('still parses an ordinary non-TAC line with no TAC keys', () => {
    const r = zLineItem.parse({ description: 'Clean', quantity: 2, unit_price: 50 })
    expect(r.tac_code).toBeUndefined()
    expect(r.service_date).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------

const READY: TacInvoiceInput = {
  providerName: 'Salt Air Cleaning',
  providerType: 'Household help',
  businessName: 'Salt Air Cleaning',
  businessAbn: '12 345 678 901',
  businessAddress: '12 Coronet Bay Rd, Coronet Bay VIC 3984',
  bankAccountName: 'Salt Air Cleaning',
  bankBsb: '063-000',
  bankAccountNumber: '12345678',
  clientName: 'Jane Client',
  clientAddress: '8 Beach St, Wonthaggi VIC 3995',
  clientClaimNumber: '2024-123456',
  clientDateOfBirth: '1980-05-01',
  clientDateOfAccident: '2024-03-02',
  issueDate: '2026-12-05',
  lineItems: [
    {
      tac_code: 'HH-FIXTURE',
      description: 'Household help — domestic assistance',
      duration_hours: 2.5,
      service_date: '2026-12-01',
    },
  ],
}

describe('validateTacInvoice', () => {
  it('passes a complete invoice', () => {
    const r = validateTacInvoice(READY)
    expect(r.blockingIssues).toEqual([])
    expect(r.ready).toBe(true)
  })

  it('blocks on each missing TAC-required field', () => {
    const cases: Array<[keyof TacInvoiceInput, string]> = [
      ['providerType', 'Provider type'],
      ['businessAbn', 'ABN'],
      ['businessAddress', 'billing address'],
      ['clientName', 'Client name'],
      ['clientAddress', 'Client address'],
      ['issueDate', 'Invoice date'],
    ]
    for (const [field, fragment] of cases) {
      const r = validateTacInvoice({ ...READY, [field]: null })
      expect(r.ready, `${field} should block`).toBe(false)
      expect(r.blockingIssues.join(' ')).toContain(fragment)
    }
  })

  it('warns about a missing date of birth but still allows the send', () => {
    const r = validateTacInvoice({ ...READY, clientDateOfBirth: null })
    expect(r.ready).toBe(true)
    expect(r.warnings.join(' ')).toContain('date of birth')
  })

  it('accepts a date of accident in place of an unknown claim number, with a warning', () => {
    const r = validateTacInvoice({ ...READY, clientClaimNumber: null })
    expect(r.ready).toBe(true)
    expect(r.warnings.join(' ')).toContain('date of accident')
  })

  it('blocks when neither claim number nor date of accident is known', () => {
    const r = validateTacInvoice({ ...READY, clientClaimNumber: null, clientDateOfAccident: null })
    expect(r.ready).toBe(false)
    expect(r.blockingIssues.join(' ')).toContain('claim number')
  })

  it('blocks on incomplete bank details, since TAC pays by EFT', () => {
    expect(validateTacInvoice({ ...READY, bankBsb: null }).ready).toBe(false)
    expect(validateTacInvoice({ ...READY, bankAccountNumber: '   ' }).ready).toBe(false)
  })

  it('falls back to the business name when no provider name is set', () => {
    const r = validateTacInvoice({ ...READY, providerName: null })
    expect(r.ready).toBe(true)
  })

  it('blocks a line missing its item number, duration and service date', () => {
    const r = validateTacInvoice({ ...READY, lineItems: [{ description: 'Household help — domestic assistance' }] })
    const joined = r.blockingIssues.join(' ')
    expect(joined).toContain('Line 1: TAC or MBS item number')
    expect(joined).toContain('Line 1: enter a duration in hours or a quantity')
    expect(joined).toContain('Line 1: date of service')
  })

  it('accepts a quantity instead of a duration', () => {
    const r = validateTacInvoice({
      ...READY,
      lineItems: [{ tac_code: 'T1', description: 'Travel to client', qty: 3, service_date: '2026-12-01' }],
    })
    expect(r.ready).toBe(true)
  })

  it('treats a zero duration as not entered', () => {
    const r = validateTacInvoice({
      ...READY,
      lineItems: [{ tac_code: 'T1', description: 'Travel to client', duration_hours: 0, service_date: '2026-12-01' }],
    })
    expect(r.ready).toBe(false)
  })

  it('blocks an invoice with no lines, and tolerates a non-array', () => {
    expect(validateTacInvoice({ ...READY, lineItems: [] }).ready).toBe(false)
    expect(validateTacInvoice({ ...READY, lineItems: null }).ready).toBe(false)
  })

  it('reports every bad line by number', () => {
    const r = validateTacInvoice({
      ...READY,
      lineItems: [
        { tac_code: 'A1', description: 'ok', qty: 1, service_date: '2026-12-01' },
        { description: 'no code' },
      ],
    })
    expect(r.blockingIssues.join(' ')).toContain('Line 2')
    expect(r.blockingIssues.join(' ')).not.toContain('Line 1')
  })
})

describe('TAC_PAYER', () => {
  it('is the TAC remittance address, not a contact row', () => {
    expect(TAC_PAYER.addressLines).toEqual(['GPO Box 2751', 'Melbourne VIC 3001'])
  })
})
