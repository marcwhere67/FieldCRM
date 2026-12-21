'use client'

import { Plus, Trash2 } from 'lucide-react'
import { formatCurrencyExact } from '@/lib/format'
import { lineSubtotal, type MoneyLine } from '@/lib/money'
import type { TacLibraryItem } from '@/lib/use-tac-items'

/**
 * The invoice line grid, shared by the new-invoice and edit-invoice modals
 * (SPEC §10 B, C, E). It was duplicated between them, which is how the TAC
 * Hours field and the mobile layout came to need fixing in two places; there is
 * now one.
 */

export interface InvoiceLine extends MoneyLine {
  /** Short title, bold on the document (SPEC §10 B). */
  item?: string
  /** Detail line beneath the title. */
  description: string
  // TAC-only, optional everywhere else (SPEC §9).
  tac_code?: string
  /** How this line is measured (SPEC §10 C). Absent means hourly. */
  tac_unit?: 'hours' | 'qty'
  service_date?: string
  duration_hours?: number
  qty?: number
}

const C = { navy: '#2C3E50', muted: '#74808B', border: 'rgba(44,62,80,0.12)' }
const inp = { width: '100%', padding: '8px 10px', fontSize: 13, border: `1px solid ${C.border}`, background: '#fff', color: C.navy }
const cell = { ...inp, padding: '7px 9px', fontSize: 12 }
const labelSt = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 6 }
const fieldLabel = { color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 3 }

/**
 * Recompute every line's subtotal from its own quantity and price.
 *
 * Lines that arrive from outside the editor — a client's saved billing
 * defaults, a seeded row from the §10 A migration — may carry no `subtotal` at
 * all, and a stale or missing one would read as $0.00 on screen and, worse, sum
 * to a $0.00 invoice total before anything is typed. The money is never trusted
 * from storage; it is derived here.
 */
export function withSubtotals(lines: InvoiceLine[]): InvoiceLine[] {
  return lines.map(l => ({
    ...l,
    quantity: Number(l.quantity ?? 0),
    unit_price: Number(l.unit_price ?? 0),
    tax_rate: Number(l.tax_rate ?? 0),
    subtotal: lineSubtotal(Number(l.quantity ?? 0), Number(l.unit_price ?? 0)),
  }))
}

export function emptyLine(): InvoiceLine {
  return { item: '', description: '', quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 }
}

/**
 * How a TAC line is measured, and so whether it gets an Hours field (SPEC §10 C).
 *
 * This is a property of the LINE, not of the item number. Salt Air bills every
 * TAC line under one code (DS0018) — hourly home services and per-job window
 * cleaning alike — so a code cannot decide it: marking the code hourly leaves
 * an Hours box on a window clean, and marking it per-unit strips the Hours TAC
 * actually wants on home services.
 *
 * Precedence: what the line says, else what the catalogue says about its code,
 * else hourly — the common case, and the safer default, since an unwanted
 * Hours box is a nuisance where a missing one loses information.
 */
export function tacUnitFor(
  line: Pick<InvoiceLine, 'tac_code' | 'tac_unit'>,
  items: TacLibraryItem[],
): 'hours' | 'qty' {
  if (line.tac_unit) return line.tac_unit
  const c = (line.tac_code ?? '').trim().toLowerCase()
  const match = c ? items.find(t => t.code.toLowerCase() === c) : undefined
  return match ? match.unit : 'hours'
}

interface Props {
  lines: InvoiceLine[]
  onChange: (lines: InvoiceLine[]) => void
  isTac: boolean
  tacItems: TacLibraryItem[]
}

export function InvoiceLinesEditor({ lines, onChange, isTac, tacItems }: Props) {
  function updateLine(index: number, patch: Partial<InvoiceLine>) {
    onChange(lines.map((line, i) => {
      if (i !== index) return line
      const next = { ...line, ...patch }
      if ('quantity' in patch || 'unit_price' in patch) {
        next.subtotal = lineSubtotal(Number(next.quantity), Number(next.unit_price))
      }
      // TAC prints one measure column. A per-unit item carries the quantity
      // there; an hourly one carries the hours. Keeping `qty` in step here
      // means the PDF never shows an em dash for a line that has a quantity.
      if (tacUnitFor(next, tacItems) === 'qty') {
        next.qty = Number(next.quantity)
        next.duration_hours = undefined
      }
      return next
    }))
  }

  // Picking a code from the library fills what the line hasn't got, so the rate
  // can't drift from the fee schedule by a typo.
  //
  // It fills BLANKS only. Salt Air bills several different jobs under one item
  // number, so typing that code on a $300 window clean must not overwrite the
  // price and wording with the catalogue's hourly $47.38. Clear the field first
  // to pull the catalogue value in.
  function applyTacItem(index: number, code: string) {
    const current = lines[index]
    const match = tacItems.find(t => t.code.toLowerCase() === code.trim().toLowerCase())
    const patch: Partial<InvoiceLine> = { tac_code: code }
    if (match) {
      if (!(current?.item ?? '').trim()) patch.item = match.description
      if (!Number(current?.unit_price)) {
        patch.unit_price = match.rate
        patch.tax_rate = match.tax_treatment === 'gst' ? 10 : 0
      }
      // A code the catalogue knows sets the measure, unless the line has
      // already been switched by hand.
      if (!current?.tac_unit) patch.tac_unit = match.unit
      if (match.unit === 'qty' && !current?.tac_unit) patch.duration_hours = undefined
    }
    updateLine(index, patch)
  }

  return (
    <div className="space-y-2">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <label style={labelSt}>Line items</label>
        <button type="button" onClick={() => onChange([...lines, emptyLine()])} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: C.navy, background: 'none', border: 'none', cursor: 'pointer' }}>
          <Plus style={{ width: 12, height: 12 }} />Add line
        </button>
      </div>

      {/* Desktop column headings. The mobile layout labels every field in place
          instead, so a narrow screen never has to infer a column (SPEC §10 E). */}
      <div className="hidden sm:grid" style={{ gridTemplateColumns: '5fr 1fr 1fr 1fr 24px', gap: 8, padding: '4px 8px' }}>
        {['Item', 'Qty', 'Price', 'Total', ''].map((h, i) => (
          <div key={i} style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', textAlign: i > 0 && i < 4 ? 'right' : 'left' }}>{h}</div>
        ))}
      </div>

      {lines.map((line, i) => {
        const unit = tacUnitFor(line, tacItems)
        const showHours = isTac && unit === 'hours'
        return (
          <div
            key={i}
            className="border sm:border-0 rounded-sm sm:rounded-none"
            style={{ borderColor: C.border, padding: 10, backgroundColor: i % 2 === 0 ? '#fff' : '#FAFAF8' }}
          >
            {/* Title row — full width on mobile, first column on desktop. */}
            <div className="sm:grid sm:grid-cols-[5fr_1fr_1fr_1fr_24px] sm:items-start sm:gap-2">
              <div>
                <span style={fieldLabel} className="sm:hidden">Item</span>
                <input
                  value={line.item ?? ''}
                  onChange={e => updateLine(i, { item: e.target.value })}
                  placeholder="Window clean"
                  style={{ ...cell, fontWeight: 500 }}
                />
                <input
                  value={line.description}
                  onChange={e => updateLine(i, { description: e.target.value })}
                  placeholder="Detail (optional) — e.g. front and rear, 12 panes"
                  style={{ ...cell, marginTop: 4, color: '#4A5A65' }}
                />
              </div>

              {/* Qty / Price / Total. Equal thirds on mobile, each labelled and
                  full width within its third; the desktop columns are the same
                  three fields unwrapped into the grid. */}
              <div className="grid grid-cols-3 gap-2 sm:contents" style={{ marginTop: 8 }}>
                <div className="sm:mt-0">
                  <span style={fieldLabel} className="sm:hidden">Qty</span>
                  <input type="number" inputMode="decimal" value={line.quantity} onChange={e => updateLine(i, { quantity: parseFloat(e.target.value) || 0 })} min="0" style={{ ...cell, textAlign: 'right' }} />
                </div>
                <div className="sm:mt-0">
                  <span style={fieldLabel} className="sm:hidden">Price</span>
                  <input type="number" inputMode="decimal" value={line.unit_price} onChange={e => updateLine(i, { unit_price: parseFloat(e.target.value) || 0 })} min="0" step="0.01" style={{ ...cell, textAlign: 'right' }} />
                </div>
                <div className="sm:mt-0">
                  <span style={fieldLabel} className="sm:hidden">Total</span>
                  {/* Styled as a field, not floating text, so the three line up
                      on mobile instead of one sitting short. */}
                  <div style={{ ...cell, border: '1px solid transparent', background: 'none', textAlign: 'right', fontWeight: 500, paddingLeft: 0, paddingRight: 0 }} className="sm:pr-0">
                    {formatCurrencyExact(lineSubtotal(Number(line.quantity), Number(line.unit_price)))}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onChange(lines.filter((_, n) => n !== i))}
                aria-label="Remove line"
                className="hidden sm:block"
                style={{ color: C.muted, background: 'none', border: 'none', cursor: 'pointer', paddingTop: 7 }}
              >
                <Trash2 style={{ width: 13, height: 13 }} />
              </button>
            </div>

            {/* TAC row. Two columns on mobile rather than three squeezed ones;
                Hours only when the item is billed by the hour (SPEC §10 C). */}
            {isTac && (
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ ...fieldLabel, marginBottom: 0 }}>Billed</span>
                {(['hours', 'qty'] as const).map(u => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => updateLine(i, u === 'qty'
                      ? { tac_unit: 'qty', duration_hours: undefined, qty: Number(line.quantity) }
                      : { tac_unit: 'hours' })}
                    style={{
                      fontSize: 10, letterSpacing: '0.06em', textTransform: 'uppercase',
                      padding: '3px 9px', cursor: 'pointer',
                      border: `1px solid ${unit === u ? C.navy : C.border}`,
                      backgroundColor: unit === u ? C.navy : '#fff',
                      color: unit === u ? '#fff' : C.muted,
                    }}
                  >
                    {u === 'hours' ? 'By the hour' : 'Per job'}
                  </button>
                ))}
              </div>
            )}

            {isTac && (
              <div className={`grid gap-2 ${showHours ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2'}`} style={{ marginTop: 8 }}>
                <div>
                  <span style={fieldLabel}>Item no.</span>
                  <input list="tac-item-codes" value={line.tac_code ?? ''} onChange={e => applyTacItem(i, e.target.value)} placeholder="HH01" style={cell} />
                </div>
                <div>
                  <span style={fieldLabel}>Date of service</span>
                  <input type="date" value={line.service_date ?? ''} onChange={e => updateLine(i, { service_date: e.target.value })} style={cell} />
                </div>
                {showHours && (
                  <div>
                    <span style={fieldLabel}>Hours</span>
                    <input type="number" inputMode="decimal" value={line.duration_hours ?? ''} onChange={e => updateLine(i, { duration_hours: parseFloat(e.target.value) || 0 })} min="0" step="0.25" style={{ ...cell, textAlign: 'right' }} />
                  </div>
                )}
              </div>
            )}

            {/* Mobile remove — a full-width target rather than a 13px icon. */}
            <button
              type="button"
              onClick={() => onChange(lines.filter((_, n) => n !== i))}
              className="sm:hidden"
              style={{ marginTop: 10, width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 0', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted, background: 'none', border: `1px solid ${C.border}`, cursor: 'pointer' }}
            >
              <Trash2 style={{ width: 12, height: 12 }} />Remove line
            </button>
          </div>
        )
      })}
    </div>
  )
}
