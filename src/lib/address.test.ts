import { describe, it, expect } from 'vitest'
import {
  resolveServiceAddress,
  serviceAddressText,
  propertyToServiceAddress,
  sameServiceAddress,
  documentSiteLine,
  type ServiceAddress,
} from './address'

const ONEOFF: ServiceAddress = { label: 'Airbnb — Unit 3', line1: '5 Beach Rd', line2: 'Unit 3', suburb: 'St Kilda', state: 'VIC', postcode: '3182' }
const CONTACT = { address_line1: '10 Home St', address_line2: null, suburb: 'Brighton', state: 'VIC', postcode: '3186' }

describe('resolveServiceAddress', () => {
  it('prefers the snapshot over the contact fallback', () => {
    const r = resolveServiceAddress(ONEOFF, CONTACT)
    expect(r).not.toBeNull()
    expect(r!.label).toBe('Airbnb — Unit 3')
    expect(r!.lines).toEqual(['5 Beach Rd', 'Unit 3', 'St Kilda VIC 3182'])
  })

  it('falls back to the contact address when there is no snapshot', () => {
    const r = resolveServiceAddress(null, CONTACT)
    expect(r!.label).toBeNull()
    expect(r!.lines).toEqual(['10 Home St', 'Brighton VIC 3186'])
  })

  it('returns null when neither has a street address', () => {
    expect(resolveServiceAddress(null, null)).toBeNull()
    expect(resolveServiceAddress(null, { address_line1: '', suburb: 'X', state: 'VIC', postcode: '3000' })).toBeNull()
  })

  it('ignores a snapshot with a blank line1 and uses the fallback', () => {
    const blank = { ...ONEOFF, line1: '  ' }
    const r = resolveServiceAddress(blank, CONTACT)
    expect(r!.lines[0]).toBe('10 Home St')
  })

  it('drops empty optional lines', () => {
    const noLine2: ServiceAddress = { ...ONEOFF, label: null, line2: null }
    const r = resolveServiceAddress(noLine2, null)
    expect(r!.lines).toEqual(['5 Beach Rd', 'St Kilda VIC 3182'])
  })
})

describe('serviceAddressText', () => {
  it('joins label + lines with newlines', () => {
    expect(serviceAddressText(ONEOFF, null)).toBe('Airbnb — Unit 3\n5 Beach Rd\nUnit 3\nSt Kilda VIC 3182')
  })
  it('is empty when nothing resolves', () => {
    expect(serviceAddressText(null, null)).toBe('')
  })
})

describe('propertyToServiceAddress', () => {
  it('snapshots a saved property row', () => {
    const snap = propertyToServiceAddress({ label: 'Home', address_line1: '1 A St', address_line2: null, suburb: 'Y', state: 'NSW', postcode: '2000' })
    expect(snap).toEqual({ label: 'Home', line1: '1 A St', line2: null, suburb: 'Y', state: 'NSW', postcode: '2000' })
  })
})

describe('sameServiceAddress', () => {
  it('matches ignoring label, case and whitespace', () => {
    const a = { ...ONEOFF }
    const b = { ...ONEOFF, label: 'Different label', line1: ' 5 beach rd ' }
    expect(sameServiceAddress(a, b)).toBe(true)
  })
  it('distinguishes different streets', () => {
    expect(sameServiceAddress(ONEOFF, { ...ONEOFF, line1: '99 Other St' })).toBe(false)
  })
  it('handles nulls', () => {
    expect(sameServiceAddress(null, null)).toBe(true)
    expect(sameServiceAddress(ONEOFF, null)).toBe(false)
  })
})

describe('documentSiteLine', () => {
  it('names the site so a builder document identifies itself', () => {
    expect(documentSiteLine({ line1: '14 Rehab Court', suburb: 'Inverloch', state: 'VIC', postcode: '3996' }))
      .toBe('14 Rehab Court, Inverloch')
  })

  it('leads with the label when the site has one', () => {
    expect(documentSiteLine({ label: 'Lot 12', line1: '3 Build St', suburb: 'Cowes', state: 'VIC', postcode: '3922' }))
      .toBe('Lot 12 — 3 Build St, Cowes')
  })

  it('is null when the document uses the client’s own address', () => {
    expect(documentSiteLine(null)).toBeNull()
    expect(documentSiteLine({ line1: '   ', suburb: '', state: '', postcode: '' })).toBeNull()
  })
})
