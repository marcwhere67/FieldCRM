import { describe, it, expect } from 'vitest'
import { contactUpdateSchema } from './contact'

// A minimal valid payload; individual tests override one field at a time.
function payload(overrides: Record<string, unknown> = {}) {
  return { first_name: 'Jane', last_name: 'Smith', status: 'active', ...overrides }
}

describe('contactUpdateSchema', () => {
  it('accepts a minimal payload and nulls every absent optional field', () => {
    const parsed = contactUpdateSchema.parse(payload())
    expect(parsed.first_name).toBe('Jane')
    expect(parsed.last_name).toBe('Smith')
    expect(parsed.email).toBeNull()
    expect(parsed.phone).toBeNull()
    expect(parsed.company_name).toBeNull()
    expect(parsed.state).toBeNull()
    expect(parsed.postcode).toBeNull()
    expect(parsed.assigned_to).toBeNull()
    expect(parsed.pipeline_stage_id).toBeNull()
  })

  it('requires first and last name (the list renders last_name[0])', () => {
    expect(contactUpdateSchema.safeParse(payload({ first_name: '  ' })).success).toBe(false)
    expect(contactUpdateSchema.safeParse(payload({ last_name: '' })).success).toBe(false)
  })

  it('trims names', () => {
    const parsed = contactUpdateSchema.parse(payload({ first_name: '  Jane  ', last_name: ' Smith ' }))
    expect(parsed.first_name).toBe('Jane')
    expect(parsed.last_name).toBe('Smith')
  })

  it('normalises AU phone numbers to E.164', () => {
    expect(contactUpdateSchema.parse(payload({ phone: '0484093136' })).phone).toBe('+61484093136')
    expect(contactUpdateSchema.parse(payload({ phone: '0484 093 136' })).phone).toBe('+61484093136')
  })

  it('treats empty strings as "not set" rather than storing them', () => {
    const parsed = contactUpdateSchema.parse(payload({
      email: '', phone: '', company_name: '', suburb: '', state: '', postcode: '',
      assigned_to: '', pipeline_stage_id: '', notes: '',
    }))
    expect(parsed.email).toBeNull()
    expect(parsed.phone).toBeNull()
    expect(parsed.company_name).toBeNull()
    expect(parsed.suburb).toBeNull()
    expect(parsed.state).toBeNull()
    expect(parsed.postcode).toBeNull()
    expect(parsed.assigned_to).toBeNull()
    expect(parsed.pipeline_stage_id).toBeNull()
    expect(parsed.notes).toBeNull()
  })

  it('rejects a malformed email but accepts and lowercases a real one', () => {
    expect(contactUpdateSchema.safeParse(payload({ email: 'not-an-email' })).success).toBe(false)
    expect(contactUpdateSchema.parse(payload({ email: ' Jane@Example.COM ' })).email).toBe('jane@example.com')
  })

  it('rejects an invalid phone number', () => {
    expect(contactUpdateSchema.safeParse(payload({ phone: '12345' })).success).toBe(false)
  })

  it('enforces a 4-digit postcode', () => {
    expect(contactUpdateSchema.parse(payload({ postcode: '3984' })).postcode).toBe('3984')
    expect(contactUpdateSchema.safeParse(payload({ postcode: '99' })).success).toBe(false)
    expect(contactUpdateSchema.safeParse(payload({ postcode: 'ABCD' })).success).toBe(false)
  })

  it('only accepts real AU states', () => {
    expect(contactUpdateSchema.parse(payload({ state: 'VIC' })).state).toBe('VIC')
    expect(contactUpdateSchema.safeParse(payload({ state: 'ZZZ' })).success).toBe(false)
  })

  it('only accepts known statuses', () => {
    for (const s of ['lead', 'prospect', 'active', 'inactive', 'archived']) {
      expect(contactUpdateSchema.safeParse(payload({ status: s })).success).toBe(true)
    }
    expect(contactUpdateSchema.safeParse(payload({ status: 'deleted' })).success).toBe(false)
  })

  it('rejects a non-uuid foreign key', () => {
    expect(contactUpdateSchema.safeParse(payload({ assigned_to: 'abc' })).success).toBe(false)
    const uuid = '00000000-0000-0000-0001-000000000001'
    expect(contactUpdateSchema.parse(payload({ pipeline_stage_id: uuid })).pipeline_stage_id).toBe(uuid)
  })

  it('strips unknown keys so a forged field cannot reach the update', () => {
    const parsed = contactUpdateSchema.parse(payload({ org_id: 'someone-elses-org', lifetime_value: 999999 }))
    expect(parsed).not.toHaveProperty('org_id')
    expect(parsed).not.toHaveProperty('lifetime_value')
  })
})

describe('contactUpdateSchema — TAC claim fields (SPEC §9)', () => {
  const base = { first_name: 'Jane', last_name: 'Client', status: 'active' as const }

  it('accepts a claim number, DOB and date of accident', () => {
    const r = contactUpdateSchema.parse({
      ...base,
      tac_claim_number: '2024-123456',
      date_of_birth: '1980-05-01',
      tac_date_of_accident: '2024-03-02',
    })
    expect(r.tac_claim_number).toBe('2024-123456')
    expect(r.date_of_birth).toBe('1980-05-01')
  })

  it('stores blanks as null rather than empty strings', () => {
    const r = contactUpdateSchema.parse({ ...base, tac_claim_number: '', date_of_birth: '' })
    expect(r.date_of_birth).toBeNull()
  })

  it('still parses an ordinary non-TAC contact with none of them', () => {
    expect(contactUpdateSchema.safeParse(base).success).toBe(true)
  })

  it('rejects a future date of birth', () => {
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
    expect(contactUpdateSchema.safeParse({ ...base, date_of_birth: tomorrow }).success).toBe(false)
  })
})
