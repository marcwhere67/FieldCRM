import { describe, it, expect } from 'vitest'
import { defaultsFromLines } from './billing-defaults'

describe('defaultsFromLines', () => {
  it('keeps the shape of the work, including the TAC item and hours', () => {
    expect(defaultsFromLines([
      { item: 'Home Services (Cleaning)', description: '', quantity: 3, unit_price: 66, tax_rate: 0, tac_code: 'DS0018', tac_unit: 'hours', duration_hours: 3 },
    ])).toEqual([
      { item: 'Home Services (Cleaning)', description: '', quantity: 3, unit_price: 66, tax_rate: 0, subtotal: 0, tac_code: 'DS0018', tac_unit: 'hours', duration_hours: 3 },
    ])
  })

  it('drops the service date, which belongs to one invoice only', () => {
    const [line] = defaultsFromLines([
      { item: 'Clean', quantity: 1, unit_price: 100, ...{ service_date: '2026-12-21' } } as never,
    ])
    expect(line).not.toHaveProperty('service_date')
  })

  it('drops blank lines rather than remembering an empty row', () => {
    expect(defaultsFromLines([
      { item: '  ', description: '', quantity: 1, unit_price: 0 },
      { item: 'Window clean', quantity: 1, unit_price: 300 },
    ])).toHaveLength(1)
  })

  it('stores no subtotal, since it is derived wherever it is read', () => {
    const [line] = defaultsFromLines([{ item: 'Clean', quantity: 2, unit_price: 50 }])
    expect(line.subtotal).toBe(0)
  })

  it('remembers nothing at all from an invoice with no described line', () => {
    expect(defaultsFromLines([{ item: '', description: '   ', quantity: 1, unit_price: 0 }])).toEqual([])
  })
})
