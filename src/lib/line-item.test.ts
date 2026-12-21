import { describe, it, expect } from 'vitest'
import { lineItemParts, lineItemOneLine, lineItemHasText } from './line-item'

describe('lineItemParts', () => {
  it('uses item as the title and description as the detail', () => {
    expect(lineItemParts({ item: 'Window clean', description: 'Front and rear, 12 panes' }))
      .toEqual({ item: 'Window clean', detail: 'Front and rear, 12 panes' })
  })

  it('returns no detail when only an item is set', () => {
    expect(lineItemParts({ item: 'Window clean' })).toEqual({ item: 'Window clean', detail: null })
  })

  it('falls back to a pre-migration description as the title', () => {
    expect(lineItemParts({ description: 'Airbnb turnover clean' }))
      .toEqual({ item: 'Airbnb turnover clean', detail: null })
  })

  it('splits a legacy description at its first line break', () => {
    expect(lineItemParts({ description: 'Window clean\nFront and rear' }))
      .toEqual({ item: 'Window clean', detail: 'Front and rear' })
  })

  it('splits a long legacy paragraph at its first sentence', () => {
    const d = 'Full window clean. Includes all external glass, tracks and sills to the ground floor.'
    expect(lineItemParts({ description: d }))
      .toEqual({ item: 'Full window clean.', detail: 'Includes all external glass, tracks and sills to the ground floor.' })
  })

  it('leaves a short single sentence whole', () => {
    expect(lineItemParts({ description: 'Clean. Tidy.' })).toEqual({ item: 'Clean. Tidy.', detail: null })
  })

  it('does not capitalise or otherwise rewrite what was typed', () => {
    expect(lineItemParts({ item: 'bond clean', description: 'as quoted' }))
      .toEqual({ item: 'bond clean', detail: 'as quoted' })
  })

  it('reports an empty line as having no text', () => {
    expect(lineItemParts({ item: '  ', description: '' })).toEqual({ item: '', detail: null })
    expect(lineItemHasText({ item: '  ', description: '' })).toBe(false)
    expect(lineItemHasText({ description: 'Anything' })).toBe(true)
  })

  it('joins both parts for single-line contexts', () => {
    expect(lineItemOneLine({ item: 'Window clean', description: '12 panes' })).toBe('Window clean — 12 panes')
    expect(lineItemOneLine({ item: 'Window clean' })).toBe('Window clean')
  })
})
