'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { melbourneDateOnly, formatCurrencyExact } from '@/lib/format'
import { DEFAULT_TURNOVER_DESCRIPTION } from '@/lib/validation/job'

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#8A9BA6', border: 'rgba(44,62,80,0.09)',
  serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

const inp: React.CSSProperties = {
  width: '100%', backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.15)',
  borderRadius: 0, color: C.fg, fontSize: 13, padding: '8px 10px', outline: 'none',
}

const labelSt: React.CSSProperties = {
  color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase',
  display: 'block', marginBottom: 6,
}

// Records an ad-hoc turnover clean that has already happened (Airbnb).
//
// Two steps behind one button: POST /api/jobs/log-clean creates the completed
// job at the client's flat rate, then — if "invoice now" is on — the existing
// complete-and-invoice route raises the invoice and emails it. The rate is
// remembered on the contact so the next turnover pre-fills.
export function LogCleanModal({
  contactId, contactName, contactEmail, defaultRate, onClose,
}: {
  contactId: string
  contactName: string
  contactEmail: string | null
  defaultRate: number | null
  onClose: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [serviceDate, setServiceDate] = useState(melbourneDateOnly())
  const [rate, setRate] = useState(defaultRate != null ? String(defaultRate) : '')
  const [description, setDescription] = useState('')
  const [invoiceNow, setInvoiceNow] = useState(true)

  const rateNum = Number(rate)
  const rateValid = rate.trim() !== '' && !Number.isNaN(rateNum) && rateNum > 0
  const canInvoice = Boolean(contactEmail)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!rateValid) { toast.error('Enter a rate greater than $0'); return }

    setSaving(true)
    const res = await fetch('/api/jobs/log-clean', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contact_id: contactId,
        service_date: serviceDate,
        rate: rateNum,
        description: description.trim() || null,
        invoice_now: invoiceNow,
      }),
    })
    const data = await res.json().catch(() => ({}))

    if (!res.ok) {
      setSaving(false)
      toast.error(data.error ?? 'Failed to log the clean')
      return
    }

    if (!invoiceNow) {
      setSaving(false)
      toast.success(`Clean logged — ${data.job?.job_number ?? 'job created'}`)
      onClose()
      router.refresh()
      return
    }

    // Invoice + email through the same route recurring jobs use. A failure
    // here is NOT a failure of the clean — the job is already saved, so say so
    // plainly rather than implying nothing happened.
    const invRes = await fetch(`/api/jobs/${data.job.id}/complete-and-invoice`, { method: 'POST' })
    const invData = await invRes.json().catch(() => ({}))
    setSaving(false)

    if (!invRes.ok) {
      toast.error(`Clean logged, but the invoice failed: ${invData.error ?? 'unknown error'}`)
    } else if (invData.sent) {
      toast.success(`Clean logged and invoice emailed to ${contactEmail}`)
    } else {
      toast.warning(`Clean logged and invoice created, but not emailed: ${invData.warning ?? 'unknown reason'}`)
    }
    onClose()
    router.refresh()
  }

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 460, maxHeight: '92vh', overflowY: 'auto' }}>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}` }}>
          <div>
            <h2 style={{ fontFamily: C.serif, color: C.navy, fontSize: 20, fontWeight: 400 }}>Log a clean</h2>
            <p style={{ color: C.muted, fontSize: 12, marginTop: 2 }}>{contactName}</p>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: 20 }} className="space-y-4">
            <div>
              <span style={labelSt}>Date of clean</span>
              <input type="date" value={serviceDate} onChange={e => setServiceDate(e.target.value)} required style={inp} />
            </div>

            <div>
              <span style={labelSt}>Rate</span>
              <input
                type="number" min="0" step="0.01" inputMode="decimal"
                value={rate} onChange={e => setRate(e.target.value)}
                placeholder="120.00" required style={inp}
              />
              <p style={{ color: C.muted, fontSize: 11, marginTop: 5 }}>
                {defaultRate != null
                  ? `Saved rate for this client. Change it here and the new rate is remembered.`
                  : `Saved against this client so the next turnover pre-fills.`}
              </p>
            </div>

            <div>
              <span style={labelSt}>Description</span>
              <input
                value={description} onChange={e => setDescription(e.target.value)}
                placeholder={DEFAULT_TURNOVER_DESCRIPTION} style={inp}
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: canInvoice ? 'pointer' : 'not-allowed' }}>
              <input
                type="checkbox" checked={invoiceNow && canInvoice} disabled={!canInvoice}
                onChange={e => setInvoiceNow(e.target.checked)}
                style={{ marginTop: 2, accentColor: C.sage }}
              />
              <span style={{ color: C.fg, fontSize: 13 }}>
                Invoice and email straight away
                <span style={{ display: 'block', color: C.muted, fontSize: 11, marginTop: 2 }}>
                  {canInvoice
                    ? `Sends to ${contactEmail}`
                    : 'This client has no email address — add one to invoice automatically'}
                </span>
              </span>
            </label>

            {rateValid && (
              <div style={{ backgroundColor: C.cream, padding: '10px 12px' }}>
                <span style={{ color: C.muted, fontSize: 11 }}>Invoice total</span>
                <span style={{ float: 'right', fontFamily: C.serif, color: C.navy, fontSize: 17 }}>{formatCurrencyExact(rateNum)}</span>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: `1px solid ${C.border}` }}>
            <button type="button" onClick={onClose} disabled={saving}
              style={{ backgroundColor: '#fff', color: '#4A5A65', border: '1px solid rgba(44,62,80,0.15)', padding: '8px 16px', fontSize: 11, letterSpacing: '0.08em' }}
              className="uppercase hover:opacity-80 transition-opacity">
              Cancel
            </button>
            <button type="submit" disabled={saving || !rateValid}
              style={{ backgroundColor: C.navy, color: '#fff', padding: '8px 16px', fontSize: 11, letterSpacing: '0.08em', opacity: saving || !rateValid ? 0.5 : 1 }}
              className="uppercase hover:opacity-80 transition-opacity">
              {saving ? 'Saving…' : invoiceNow && canInvoice ? 'Log & invoice' : 'Log clean'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
