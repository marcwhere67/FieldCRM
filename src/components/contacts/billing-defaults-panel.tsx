'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTacItems } from '@/lib/use-tac-items'
import { InvoiceLinesEditor, emptyLine, withSubtotals, type InvoiceLine } from '@/components/invoices/invoice-lines-editor'

/**
 * A client's saved billing defaults (SPEC §10 A): the lines a new invoice for
 * this client starts from, and whether it is billed to the TAC.
 *
 * It uses the invoice line editor itself rather than a reduced copy of it, so
 * what is saved here looks exactly like what appears on the invoice — including
 * the TAC item number, which is the field that was being re-keyed every time.
 */

const C = { navy: '#2C3E50', muted: '#74808B', border: 'rgba(44,62,80,0.12)' }

interface Props {
  contactId: string
  /** Managers only — the rows carry prices, matching the API. */
  canEdit: boolean
}

export function BillingDefaultsPanel({ contactId, canEdit }: Props) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [isTacDefault, setIsTacDefault] = useState(false)
  const [lines, setLines] = useState<InvoiceLine[]>([])
  const tacItems = useTacItems(isTacDefault)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/contacts/${contactId}/billing-defaults`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (cancelled || !d) return
        setIsTacDefault(!!d.is_tac_default)
        setLines(withSubtotals(Array.isArray(d.lines) ? d.lines : []))
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [contactId])

  async function save() {
    setSaving(true)
    const res = await fetch(`/api/contacts/${contactId}/billing-defaults`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_tac_default: isTacDefault, lines }),
    })
    const data = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { toast.error(data?.error ?? 'Could not save billing defaults'); return }
    setLines(withSubtotals(Array.isArray(data?.lines) ? data.lines : lines))
    toast.success('Billing defaults saved')
  }

  if (loading) return null

  return (
    <div style={{ border: `1px solid ${C.border}`, padding: 16, marginBottom: 20, backgroundColor: '#fff' }}>
      <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase' }}>Billing defaults</p>
      <p style={{ color: C.muted, fontSize: 11, marginTop: 6, lineHeight: 1.5 }}>
        What a new invoice for this client starts from — the clean, the price, and for TAC work
        the item number. Every field stays editable on the invoice itself, and changing these
        never alters an invoice that already exists.
      </p>

      {/* Datalist for the TAC item picker inside the shared editor. */}
      <datalist id="tac-item-codes">
        {tacItems.map(t => <option key={t.id} value={t.code}>{`${t.description} — $${t.rate}`}</option>)}
      </datalist>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: canEdit ? 'pointer' : 'default', marginTop: 12 }}>
        <input
          type="checkbox"
          checked={isTacDefault}
          disabled={!canEdit}
          onChange={e => setIsTacDefault(e.target.checked)}
          style={{ accentColor: C.navy, width: 14, height: 14 }}
        />
        <span style={{ color: C.navy, fontSize: 13 }}>This client&rsquo;s work is billed to the TAC</span>
      </label>
      <p style={{ color: C.muted, fontSize: 11, marginTop: 4, marginLeft: 22, lineHeight: 1.5 }}>
        Ticks &ldquo;Bill to TAC&rdquo; on their invoices, including one converted from a job, so the
        invoice is sent to the TAC rather than to the client.
      </p>

      <div style={{ marginTop: 14, opacity: canEdit ? 1 : 0.6, pointerEvents: canEdit ? 'auto' : 'none' }}>
        {lines.length === 0 ? (
          <button
            type="button"
            onClick={() => setLines([emptyLine()])}
            style={{ fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.navy, background: 'none', border: `1px solid ${C.border}`, padding: '7px 14px', cursor: 'pointer' }}
          >
            Add a default line
          </button>
        ) : (
          <InvoiceLinesEditor lines={lines} onChange={setLines} isTac={isTacDefault} tacItems={tacItems} />
        )}
      </div>

      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            style={{ padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer' }}
          >
            {saving ? 'Saving…' : 'Save defaults'}
          </button>
        </div>
      )}
    </div>
  )
}
