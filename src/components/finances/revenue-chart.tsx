'use client'

import { useEffect, useRef } from 'react'

const C = {
  navy: '#2C3E50', sage: '#76A58F', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
}

interface MonthBar {
  label: string
  year: number
  revenue: number
  expenses: number
}

interface Props {
  data: MonthBar[]
}

// Bars carry their own figure because the chart is read on a phone, where a
// hover tooltip never fires. Abbreviated so it still fits a ~52px column.
function shortMoney(n: number): string {
  if (n <= 0) return ''
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`
  return `$${Math.round(n)}`
}

const BAR_AREA = 128

export function RevenueChart({ data }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const maxVal = Math.max(...data.flatMap(d => [d.revenue, d.expenses]), 1)

  // Open on the most recent month — history scrolls back to the left.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [data.length])

  return (
    <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Revenue vs Expenses</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.muted, fontSize: 11 }}>
            <span style={{ width: 10, height: 10, backgroundColor: C.sage, display: 'inline-block' }} />Revenue
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.muted, fontSize: 11 }}>
            <span style={{ width: 10, height: 10, backgroundColor: 'rgba(44,62,80,0.18)', display: 'inline-block' }} />Expenses
          </span>
        </div>
      </div>

      {/* Scrolls horizontally rather than squeezing every month since the
          business started into the width of a phone. */}
      <div ref={scrollRef} style={{ overflowX: 'auto', overflowY: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, minWidth: '100%', width: 'max-content' }}>
          {data.map((d, i) => {
            const revH = Math.round((d.revenue / maxVal) * BAR_AREA)
            const expH = Math.round((d.expenses / maxVal) * BAR_AREA)
            return (
              <div key={`${d.year}-${d.label}`} style={{ flex: '1 0 52px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <span style={{ fontSize: 9, color: C.navy, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', height: 12 }}>
                  {shortMoney(d.revenue)}
                </span>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, width: '100%', justifyContent: 'center', height: BAR_AREA }}>
                  <div title={`Revenue: $${d.revenue.toFixed(2)}`}
                    style={{ flex: 1, backgroundColor: C.sage, maxWidth: 18, height: revH || 2, alignSelf: 'flex-end', transition: 'height 300ms' }} />
                  <div title={`Expenses: $${d.expenses.toFixed(2)}`}
                    style={{ flex: 1, backgroundColor: 'rgba(44,62,80,0.18)', maxWidth: 18, height: expH || 2, alignSelf: 'flex-end', transition: 'height 300ms' }} />
                </div>
                <span style={{ fontSize: 10, color: C.muted, whiteSpace: 'nowrap' }}>{d.label}</span>
                {/* Year repeated under every column so it stays readable
                    wherever the strip happens to be scrolled. */}
                <span style={{ fontSize: 9, color: C.muted, opacity: i === 0 || data[i - 1].year !== d.year ? 1 : 0.45, whiteSpace: 'nowrap' }}>
                  {String(d.year).slice(2)}
                </span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
