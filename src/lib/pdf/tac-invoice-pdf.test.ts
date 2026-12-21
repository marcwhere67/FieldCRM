import { describe, it, expect } from 'vitest'
import { computeTacLine, sumTacLines, TAC_ADDRESS_LINES } from './tac-invoice-pdf'

describe('computeTacLine', () => {
  it('resolves the seven TAC columns from a line', () => {
    const r = computeTacLine({
      tac_code: 'HH01', service_date: '2026-12-01',
      description: 'Household help', duration_hours: 2.5, quantity: 2.5, unit_price: 68.5,
    })
    expect(r).toMatchObject({
      code: 'HH01', date: '1 Dec 2026', item: 'Household help', detail: null, measure: '2.5 hrs',
    })
    expect(r.fee).toBe(171.25)
  })

  it('is GST-free by default, and still reports a GST figure', () => {
    const r = computeTacLine({ description: 'x', quantity: 1, unit_price: 100 })
    expect(r.gst).toBe(0)
    expect(r.total).toBe(100)
  })

  it('computes GST when a line is taxable', () => {
    const r = computeTacLine({ description: 'x', quantity: 1, unit_price: 100, tax_rate: 10 })
    expect(r.gst).toBe(10)
    expect(r.total).toBe(110)
  })

  it('prefers a stored subtotal over quantity x unit_price', () => {
    expect(computeTacLine({ description: 'x', quantity: 3, unit_price: 10, subtotal: 25 }).fee).toBe(25)
  })

  it('singularises one hour and falls back to quantity', () => {
    expect(computeTacLine({ description: 'x', duration_hours: 1 }).measure).toBe('1 hr')
    expect(computeTacLine({ description: 'x', qty: 3 }).measure).toBe('3')
  })

  it('shows an em dash rather than a zero when neither is entered', () => {
    expect(computeTacLine({ description: 'x' }).measure).toBe('—')
    expect(computeTacLine({ description: 'x', duration_hours: 0 }).measure).toBe('—')
  })

  it('falls back to an em dash for a missing code or date', () => {
    const r = computeTacLine({ description: 'x', tac_code: '   ' })
    expect(r.code).toBe('—')
    expect(r.date).toBe('—')
  })

  it('does not crash on an unparseable date', () => {
    expect(computeTacLine({ description: 'x', service_date: 'not-a-date' }).date).toBe('—')
  })

  it('rounds to the cent rather than carrying float drift', () => {
    const r = computeTacLine({ description: 'x', quantity: 3, unit_price: 10.1, tax_rate: 10 })
    expect(r.fee).toBe(30.3)
    expect(r.gst).toBe(3.03)
    expect(r.total).toBe(33.33)
  })
})

describe('sumTacLines', () => {
  it('totals the same rows the PDF prints', () => {
    const lines = [
      computeTacLine({ description: 'a', quantity: 2, unit_price: 68.5 }),
      computeTacLine({ description: 'b', quantity: 1, unit_price: 30 }),
    ]
    expect(sumTacLines(lines)).toEqual({ fee: 167, gst: 0, total: 167 })
  })

  it('returns zeroes for an empty invoice rather than NaN', () => {
    expect(sumTacLines([])).toEqual({ fee: 0, gst: 0, total: 0 })
  })

  it('keeps fee + GST = total to the cent across many lines', () => {
    const lines = Array.from({ length: 7 }, () =>
      computeTacLine({ description: 'x', quantity: 1, unit_price: 10.1, tax_rate: 10 }),
    )
    const t = sumTacLines(lines)
    expect(t.total).toBe(77.77)
    expect(Math.round((t.fee + t.gst) * 100) / 100).toBe(t.total)
  })
})

describe('TAC_ADDRESS_LINES', () => {
  it('is the TAC remittance address', () => {
    expect([...TAC_ADDRESS_LINES]).toEqual(['TAC', 'GPO Box 2751', 'Melbourne VIC 3001'])
  })
})
