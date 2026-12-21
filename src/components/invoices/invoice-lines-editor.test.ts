import { describe, it, expect } from 'vitest'
import { tacUnitFor, emptyLine, withSubtotals } from './invoice-lines-editor'
import type { TacLibraryItem } from '@/lib/use-tac-items'

const items: TacLibraryItem[] = [
  { id: '1', code: 'HH01', description: 'Household help', rate: 68.5, unit: 'hours', tax_treatment: 'gst_free' },
  { id: '2', code: 'WC01', description: 'Window clean', rate: 180, unit: 'qty', tax_treatment: 'gst_free' },
]

describe('tacUnitFor', () => {
  it('follows the line itself when it has been set by hand', () => {
    // Salt Air bills hourly home services and per-job window cleaning under the
    // same code (DS0018), so the line wins over the catalogue.
    expect(tacUnitFor({ tac_code: 'HH01', tac_unit: 'qty' }, items)).toBe('qty')
    expect(tacUnitFor({ tac_code: 'WC01', tac_unit: 'hours' }, items)).toBe('hours')
  })

  it('falls back to the catalogue when the line says nothing', () => {
    expect(tacUnitFor({ tac_code: 'HH01' }, items)).toBe('hours')
    expect(tacUnitFor({ tac_code: 'WC01' }, items)).toBe('qty')
  })

  it('ignores case and surrounding space, as the picker types it', () => {
    expect(tacUnitFor({ tac_code: '  wc01 ' }, items)).toBe('qty')
  })

  it('defaults to hourly for a blank or unrecognised code', () => {
    // Hourly is the safer default: a stray Hours box is a nuisance, a missing
    // one loses a figure TAC asks for.
    expect(tacUnitFor({}, items)).toBe('hours')
    expect(tacUnitFor({ tac_code: '' }, items)).toBe('hours')
    expect(tacUnitFor({ tac_code: 'ZZ99' }, items)).toBe('hours')
  })
})

describe('emptyLine', () => {
  it('starts with both text fields present and nothing billed', () => {
    expect(emptyLine()).toEqual({ item: '', description: '', quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 })
  })
})

describe('withSubtotals', () => {
  it('derives a subtotal for a stored line that has none', () => {
    // The shape the §10 A migration seeds: no subtotal key at all.
    const [line] = withSubtotals([
      { item: 'Home Services (Cleaning)', description: '', quantity: 1, unit_price: 198, tax_rate: 0 } as never,
    ])
    expect(line.subtotal).toBe(198)
  })

  it('overrides a stale stored subtotal rather than trusting it', () => {
    const [line] = withSubtotals([
      { item: 'Clean', description: '', quantity: 3, unit_price: 50, tax_rate: 0, subtotal: 0 },
    ])
    expect(line.subtotal).toBe(150)
  })

  it('coerces numeric strings, as jsonb money comes back', () => {
    const [line] = withSubtotals([
      { item: 'Clean', description: '', quantity: '2', unit_price: '68.50', tax_rate: '0' } as never,
    ])
    expect(line.subtotal).toBe(137)
    expect(line.unit_price).toBe(68.5)
  })
})
