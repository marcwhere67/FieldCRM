'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { X, Plus, Trash2 } from 'lucide-react'
import { formatCurrencyExact } from '@/lib/format'
import { computeTotals, lineSubtotal, type MoneyLine } from '@/lib/money'
import { ContactPicker } from '@/components/contacts/contact-picker'
import { AddressPicker } from '@/components/properties/address-picker'
import { useTacItems } from '@/lib/use-tac-items'
import type { ServiceAddressSelection } from '@/lib/address'

interface InvoiceLine extends MoneyLine {
  description: string
  // TAC-only, optional everywhere else (SPEC §9).
  tac_code?: string
  service_date?: string
  duration_hours?: number
}

const C = { navy: '#2C3E50', muted: '#74808B', border: 'rgba(44,62,80,0.12)' }
const inp = { width: '100%', padding: '8px 10px', fontSize: 13, border: `1px solid ${C.border}`, background: '#fff', color: C.navy }
const labelSt = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 6 }

interface Contact { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }

interface Props {
  contacts: Contact[]
  onClose: () => void
  /** Preselect a client (e.g. when opened from a contact's page). */
  defaultContactId?: string
}

export function NewInvoiceModal({ contacts, onClose, defaultContactId }: Props) {
  const router = useRouter()
  const [contactId, setContactId] = useState(defaultContactId ?? '')
  const [addressSel, setAddressSel] = useState<ServiceAddressSelection>({ property_id: null, service_address: null, save_new: false })
  function changeContact(id: string) {
    setContactId(id)
    setAddressSel({ property_id: null, service_address: null, save_new: false })
  }
  const [lineItems, setLineItems] = useState<InvoiceLine[]>([
    { description: '', quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 },
  ])
  const [saving, setSaving] = useState(false)
  const [isTac, setIsTac] = useState(false)
  const tacItems = useTacItems(isTac)
  const [purchaseOrder, setPurchaseOrder] = useState('')

  const { subtotal, tax, total } = computeTotals(lineItems)

  function updateLine(index: number, field: keyof InvoiceLine, value: string | number) {
    setLineItems(prev => prev.map((item, i) => {
      if (i !== index) return item
      const updated = { ...item, [field]: value }
      if (field === 'quantity' || field === 'unit_price') updated.subtotal = lineSubtotal(Number(updated.quantity), Number(updated.unit_price))
      return updated
    }))
  }

  // Picking a code from the library fills the line's description, rate and
  // GST treatment, so the rate can't drift from the fee schedule by a typo.
  function applyTacItem(index: number, code: string) {
    const match = tacItems.find(t => t.code.toLowerCase() === code.trim().toLowerCase())
    setLineItems(prev => prev.map((item, i) => {
      if (i !== index) return item
      const next = { ...item, tac_code: code }
      if (match) {
        next.description = match.description
        next.unit_price = match.rate
        next.tax_rate = match.tax_treatment === 'gst' ? 10 : 0
        next.subtotal = lineSubtotal(Number(next.quantity), Number(match.rate))
      }
      return next
    }))
  }

  function addLine() { setLineItems(prev => [...prev, { description: '', quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 }]) }
  function removeLine(index: number) { setLineItems(prev => prev.filter((_, i) => i !== index)) }

  async function createInvoice() {
    if (!contactId) { toast.error('Please select a client'); return }
    const items = lineItems.filter(i => i.description.trim() !== '')
    if (items.length === 0) { toast.error('Add at least one line item'); return }

    const serviceAddress = addressSel.service_address && addressSel.service_address.line1.trim() ? addressSel.service_address : null
    setSaving(true)
    const res = await fetch('/api/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contact_id: contactId, line_items: items,
        property_id: addressSel.property_id, service_address: serviceAddress,
        save_new: serviceAddress ? addressSel.save_new : false,
        is_tac: isTac,
        tac_purchase_order: isTac ? purchaseOrder.trim() || null : null,
      }),
    })
    const data = await res.json()
    setSaving(false)
    if (!res.ok) { toast.error(data.error ?? 'Failed to create invoice'); return }

    toast.success('Invoice created')
    router.push(`/invoices/${data.id}`)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.4)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
          <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>New invoice</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div style={{ padding: 20 }} className="space-y-4">
          <p style={{ color: C.muted, fontSize: 11 }}>
            For clients billed directly with no quote step first — e.g. Airbnb/property-manager cleans.
          </p>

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
                  Addressed to the TAC, not the client. Pick the injured client below — they are identified on the invoice but never billed or chased.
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

          <div>
            <label style={labelSt}>Client</label>
            <ContactPicker contacts={contacts} value={contactId} onChange={changeContact} />
          </div>

          {contactId && (
            <div>
              <label style={labelSt}>Service / billing address</label>
              <AddressPicker contactId={contactId} value={addressSel} onChange={setAddressSel} />
            </div>
          )}

          <div className="space-y-2">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={labelSt}>Line items</label>
              <button onClick={addLine} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: C.navy, background: 'none', border: 'none', cursor: 'pointer' }}>
                <Plus style={{ width: 12, height: 12 }} />Add line
              </button>
            </div>
            <div className="hidden sm:grid" style={{ gridTemplateColumns: '5fr 1fr 1fr 1fr 24px', gap: 8, padding: '4px 8px' }}>
              {['Item', 'Qty', 'Price', 'Total', ''].map((h, i) => (
                <div key={i} style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', textAlign: i > 0 && i < 4 ? 'right' : 'left' }}>{h}</div>
              ))}
            </div>
            {lineItems.map((item, i) => (
              <div key={i} className="grid grid-cols-1 sm:grid-cols-[5fr_1fr_1fr_1fr_24px]" style={{ gap: 8, alignItems: 'center', padding: '8px 4px', backgroundColor: i % 2 === 0 ? '#fff' : '#FAFAF8' }}>
                <input value={item.description} onChange={e => updateLine(i, 'description', e.target.value)} placeholder="Item description" style={{ ...inp, padding: '5px 8px', fontSize: 12 }} />
                <div className="grid grid-cols-3 gap-2 sm:contents">
                  <div>
                    <span className="sm:hidden" style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Qty</span>
                    <input type="number" value={item.quantity} onChange={e => updateLine(i, 'quantity', parseFloat(e.target.value) || 0)} min="0" style={{ ...inp, padding: '5px 8px', fontSize: 12, textAlign: 'right' }} />
                  </div>
                  <div>
                    <span className="sm:hidden" style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Price</span>
                    <input type="number" value={item.unit_price} onChange={e => updateLine(i, 'unit_price', parseFloat(e.target.value) || 0)} min="0" style={{ ...inp, padding: '5px 8px', fontSize: 12, textAlign: 'right' }} />
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span className="sm:hidden block" style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Total</span>
                    <span style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>{formatCurrencyExact(item.subtotal ?? 0)}</span>
                  </div>
                </div>
                <button onClick={() => removeLine(i)} style={{ color: C.muted, background: 'none', border: 'none', cursor: 'pointer', justifySelf: 'end' }} className="sm:justify-self-auto">
                  <Trash2 style={{ width: 13, height: 13 }} />
                </button>
                {isTac && (
                  <div className="grid grid-cols-3 gap-2" style={{ gridColumn: '1 / -1', paddingTop: 2 }}>
                    <div>
                      <span style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Item no.</span>
                      <input list="tac-item-codes" value={item.tac_code ?? ''} onChange={e => applyTacItem(i, e.target.value)} placeholder="HH01" style={{ ...inp, padding: '5px 8px', fontSize: 12 }} />
                    </div>
                    <div>
                      <span style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Date of service</span>
                      <input type="date" value={item.service_date ?? ''} onChange={e => updateLine(i, 'service_date', e.target.value)} style={{ ...inp, padding: '5px 8px', fontSize: 12 }} />
                    </div>
                    <div>
                      <span style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Hours</span>
                      <input type="number" value={item.duration_hours ?? ''} onChange={e => updateLine(i, 'duration_hours', parseFloat(e.target.value) || 0)} min="0" step="0.25" style={{ ...inp, padding: '5px 8px', fontSize: 12, textAlign: 'right' }} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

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
          <button onClick={createInvoice} disabled={saving} style={{ padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer' }} className="uppercase hover:opacity-90 transition-opacity">
            Create invoice
          </button>
        </div>
      </div>
    </div>
  )
}
