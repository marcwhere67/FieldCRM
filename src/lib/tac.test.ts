import { describe, it, expect } from 'vitest'
import { resolveTacClient, buildTacSnapshot, formatContactAddress, contactName } from './tac'

const CONTACT = {
  first_name: 'Jane', last_name: 'Client',
  address_line1: '8 Beach St', address_line2: null,
  suburb: 'Wonthaggi', state: 'VIC', postcode: '3995',
  tac_claim_number: '2024-123456', date_of_birth: '1980-05-01', tac_date_of_accident: '2024-03-02',
}

describe('formatContactAddress', () => {
  it('builds a one-line AU address', () => {
    expect(formatContactAddress(CONTACT)).toBe('8 Beach St, Wonthaggi VIC 3995')
  })
  it('includes line 2 when present', () => {
    expect(formatContactAddress({ ...CONTACT, address_line2: 'Unit 3' })).toBe(
      '8 Beach St, Unit 3, Wonthaggi VIC 3995',
    )
  })
  it('returns null rather than stray commas when nothing is set', () => {
    expect(formatContactAddress({})).toBeNull()
    expect(formatContactAddress(null)).toBeNull()
  })
})

describe('contactName', () => {
  it('joins the parts and tolerates a missing surname', () => {
    expect(contactName(CONTACT)).toBe('Jane Client')
    expect(contactName({ first_name: 'Jane' })).toBe('Jane')
    expect(contactName(null)).toBe('')
  })
})

describe('buildTacSnapshot', () => {
  it('freezes the claim details that the PDF prints', () => {
    expect(buildTacSnapshot(CONTACT)).toEqual({
      client_name: 'Jane Client',
      client_address: '8 Beach St, Wonthaggi VIC 3995',
      claim_number: '2024-123456',
      date_of_birth: '1980-05-01',
      date_of_accident: '2024-03-02',
    })
  })
  it('produces nulls rather than undefined for a bare contact', () => {
    expect(buildTacSnapshot({})).toEqual({
      client_name: '', client_address: null, claim_number: null,
      date_of_birth: null, date_of_accident: null,
    })
  })
})

describe('resolveTacClient', () => {
  it('uses the live contact while there is no snapshot', () => {
    expect(resolveTacClient(null, CONTACT).claim_number).toBe('2024-123456')
  })

  it('prefers the snapshot, so a sent invoice never changes when the contact is edited', () => {
    const snapshot = buildTacSnapshot(CONTACT)
    const edited = { ...CONTACT, tac_claim_number: '9999-999999', first_name: 'Janet' }
    const r = resolveTacClient(snapshot, edited)
    expect(r.claim_number).toBe('2024-123456')
    expect(r.name).toBe('Jane Client')
  })
})
