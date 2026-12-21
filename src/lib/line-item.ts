// The single rule for how a quote/invoice line reads on a document (SPEC §10 B).
//
// A line is an ITEM — short, the thing sold, printed bold on its own line — and
// an optional DETAIL beneath it. Five surfaces render lines (invoice PDF, TAC
// PDF, invoice detail page, client portal, invoice email), and they must not
// drift from one another, so none of them decides this for itself: they all
// call `lineItemParts`.
//
// `item` is new as of 2026-12-21 and `description` is the older single field,
// so the fallback below is not defensive padding — it is what makes a row
// written before the migration, or by an older offline client, still print a
// title rather than a blank.

export interface LineItemText {
  item?: string | null
  description?: string | null
}

export interface LineItemParts {
  /** The bold title. Never blank unless the line has no text at all. */
  item: string
  /** The detail line beneath, or null when there is nothing more to say. */
  detail: string | null
}

/** Where a one-field description splits into title and detail. */
function splitDescription(description: string): LineItemParts {
  const br = description.indexOf('\n')
  if (br > -1) {
    const item = description.slice(0, br).trim()
    const detail = description.slice(br + 1).trim()
    return { item, detail: detail || null }
  }
  // Long single paragraph: the first sentence carries the title.
  if (description.length > 60) {
    const stop = description.indexOf('. ')
    if (stop > -1) {
      return { item: description.slice(0, stop + 1).trim(), detail: description.slice(stop + 2).trim() || null }
    }
  }
  return { item: description.trim(), detail: null }
}

export function lineItemParts(line: LineItemText): LineItemParts {
  const item = (line.item ?? '').trim()
  const description = (line.description ?? '').trim()

  if (item) return { item, detail: description || null }
  if (!description) return { item: '', detail: null }
  return splitDescription(description)
}

/**
 * The line as one string, for places that genuinely cannot show two lines —
 * a CSV export, a subject line, a narrow summary row.
 */
export function lineItemOneLine(line: LineItemText): string {
  const { item, detail } = lineItemParts(line)
  return [item, detail].filter(Boolean).join(' — ')
}

/**
 * Does this line carry any text at all? The tax-invoice check (§3) requires at
 * least one described line, and after §10 B the text may live in either field.
 */
export function lineItemHasText(line: LineItemText): boolean {
  return lineItemParts(line).item !== '' || !!lineItemParts(line).detail
}
