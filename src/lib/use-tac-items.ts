'use client'

import { useEffect, useState } from 'react'

// Active TAC item library for the invoice-line picker (SPEC §9). Fetched only
// once an invoice is actually marked "Bill to TAC", so a normal invoice never
// pays for the request.
export interface TacLibraryItem {
  id: string
  code: string
  description: string
  rate: number
  unit: 'hours' | 'qty'
  tax_treatment: 'gst' | 'gst_free' | 'input_taxed'
}

export function useTacItems(enabled: boolean): TacLibraryItem[] {
  const [items, setItems] = useState<TacLibraryItem[]>([])

  useEffect(() => {
    if (!enabled || items.length > 0) return
    let cancelled = false
    fetch('/api/tac-items')
      .then(r => (r.ok ? r.json() : []))
      .then(d => { if (!cancelled && Array.isArray(d)) setItems(d) })
      .catch(() => { /* picker is a convenience — typing the code still works */ })
    return () => { cancelled = true }
  }, [enabled, items.length])

  return items
}
