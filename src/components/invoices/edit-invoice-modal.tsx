'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { formatCurrencyExact } from '@/lib/format'
import { computeTotals, lineSubtotal } from '@/lib/money'
import { AddressPicker } from '@/components/properties/address-picker'
import { useTacItems } from '@/lib/use-tac-items'
import type { ServiceAddress, ServiceAddressSelection } from '@/lib/address'
import { InvoiceLinesEditor, emptyLine, type InvoiceLine } from './invoice-lines-editor'
import { lineItemHasText } from '@/lib/line-item'

const C = { navy: '#2C3E50', muted: '#74808B', border: 'rgba(44,62,80,0.12)' }
const inp = { width: '100%', padding: '8px 10px', fontSize: 13, border: `1px solid ${C.border}`, background: '#fff', color: C.navy }
const labelSt = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 6 }

interface Props {
  invoiceId: string
  invoiceNumber: string | null
  initialLines: InvoiceLine[]
  contactId: string
  initialPropertyId?: string | null
  initialServiceAddress?: ServiceAddress | null
  initialIsTac?: boolean
  initialPurchaseOrder?: string | null
  onClose: () => void
  // Called after a successful save. wasSent lets the parent prompt a re-send.
  onSaved: () => void
}

export function EditInvoiceModal({ invoiceId, invoiceNumber, initialLines, contactId, initialPropertyId, initialServiceAddress, initialIsTac, initialPurchaseOrder, onClose, onSaved }: Props) {
  const [isTac, setIsTac] = useState(initialIsTac ?? false)
  const tacItems = useTacItems(isTac)
  const [purchaseOrder, setPurchaseOrder] = useState(initialPurchaseOrder ?? '')
  const [lineItems, setLineItems] = useState<InvoiceLine[]>(
    initialLines.length > 0
      ? initialLines.map(l => ({ ...l, subtotal: lineSubtotal(Number(l.quantity), Number(l.unit_price)) }))
      : [emptyLine()],
  )
  const [addressSel, setAddressSel] = useState<ServiceAddressSelection>({
    property_id: initialPropertyId ?? null,
    service_address: initialServiceAddress ?? null,
    save_new: false,
  })
  const [saving, setSaving] = useState(false)
  const [rememberDefaults, setRememberDefaults] = useState(true)

  const { subtotal, tax, total } = computeTotals(lineItems)


  async function save() {
    const items = lineItems.filter(lineItemHasText)
    if (items.length === 0) { toast.error('Add at least one line item'); return }

    const serviceAddress = addressSel.service_address && addressSel.service_address.line1.trim() ? addressSel.service_address : null
    setSaving(true)
    const res = await fetch(`/api/invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        line_items: items,
        property_id: addressSel.property_id, service_address: serviceAddress,
        save_new: serviceAddress ? addressSel.save_new : false,
        remember_defaults: rememberDefaults,
        is_tac: isTac,
        tac_purchase_order: isTac ? purchaseOrder.trim() || null : null,
      }),
    })
    const data = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { toast.error(data?.error ?? 'Failed to update invoice'); return }

    toast.success('Invoice updated')
    onSaved()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.4)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
          <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>Edit invoice{invoiceNumber ? ` ${invoiceNumber}` : ''}</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div style={{ padding: 20 }} className="space-y-4">
          {/* Bill-to switch (SPEC §9). Off by default, so a normal invoice is
              untouched; on, the extra TAC fields appear and nothing else moves. */}
          <div style={{ border: `1px solid ${C.border}`, padding: '10px 12px', backgroundColor: isTac ? '#F3F7F5' : '#fff' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={isTac} onChange={e => setIsTac(e.target.checked)} style={{ accentColor: C.navy, width: 14, height: 14 }} />
              <span style={{ color: C.navy, fontSize: 13 }}>Bill to TAC</span>
            </label>
            {isTac && (
              <div className="space-y-2" style={{ marginTop: 10 }}>
                <p style={{ color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
                  Addressed to the TAC, not the client. The client is never emailed and never chased for payment.
                </p>
                <datalist id="tac-item-codes">
                  {tacItems.map(t => <option key={t.id} value={t.code}>{`${t.description} — $${t.rate}`}</option>)}
                </datalist>
                <div>
                  <label style={labelSt}>Purchase order number (if TAC supplied one)</label>
                  <input value={purchaseOrder} onChange={e => setPurchaseOrder(e.target.value)} placeholder="PO-123456" style={inp} />
                </div>
              </div>
            )}
          </div>

          {contactId && (
            <div>
              <label style={labelSt}>Service / billing address</label>
              <AddressPicker contactId={contactId} value={addressSel} onChange={setAddressSel} />
            </div>
          )}
          <InvoiceLinesEditor lines={lineItems} onChange={setLineItems} isTac={isTac} tacItems={tacItems} />

          {/* Remember these lines for next time (SPEC §10 A) — the same
              bargain as "remember this rate" on a logged clean. Clear it on a
              one-off so an unusual invoice doesn't become the standing one. */}
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={rememberDefaults}
              onChange={e => setRememberDefaults(e.target.checked)}
              style={{ accentColor: C.navy, width: 14, height: 14, marginTop: 2 }}
            />
            <span style={{ color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
              Remember these lines for this client, so their next invoice starts here.
              Untick for a one-off.
            </span>
          </label>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <div style={{ width: 200 }} className="space-y-1">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>Subtotal</span><span>{formatCurrencyExact(subtotal)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>Tax</span><span>{formatCurrencyExact(tax)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 500, color: C.navy }}><span>Total</span><span>{formatCurrencyExact(total)}</span></div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '16px 20px', borderTop: `1px solid ${C.border}` }}>
          <button onClick={onClose} style={{ padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid ${C.border}`, color: C.muted, background: '#fff', cursor: 'pointer' }} className="uppercase">
            Cancel
          </button>
          <button onClick={save} disabled={saving} style={{ padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer' }} className="uppercase hover:opacity-90 transition-opacity">
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  )
}
