'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { melbourneDateOnly, formatCurrencyExact } from '@/lib/format'
import { DEFAULT_TURNOVER_DESCRIPTION } from '@/lib/validation/job'
import { SendEmailModal, type EmailDraft } from '@/components/emails/send-email-modal'

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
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
// POST /api/jobs/log-clean creates the completed job at the client's flat rate.
// If "invoice this clean" is on, POST /api/jobs/[jobId]/invoice then raises a
// DRAFT invoice and we open the shared Review & send modal (email + PDF preview)
// so it can be checked before sending via /api/invoices/[id]/send — the same
// path the invoice detail page uses. The rate + line description are remembered
// on the contact so the next turnover pre-fills.
export function LogCleanModal({
  contactId, contactName, contactEmail, defaultRate, defaultDescription, onClose,
}: {
  contactId: string
  contactName: string
  contactEmail: string | null
  defaultRate: number | null
  defaultDescription: string | null
  onClose: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [serviceDate, setServiceDate] = useState(melbourneDateOnly())
  const [rate, setRate] = useState(defaultRate != null ? String(defaultRate) : '')
  const [description, setDescription] = useState(defaultDescription ?? '')
  const [invoiceNow, setInvoiceNow] = useState(true)
  // Once the clean is logged and its DRAFT invoice prepared, we switch from the
  // form to the Review & send modal (email + PDF preview) instead of firing off
  // the email blind.
  const [invoiceId, setInvoiceId] = useState<string | null>(null)
  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null)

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

    // Prepare the invoice as a DRAFT (not sent) so it can be previewed. A
    // failure here is NOT a failure of the clean — the job is already saved.
    const invRes = await fetch(`/api/jobs/${data.job.id}/invoice`, { method: 'POST' })
    const invData = await invRes.json().catch(() => ({}))
    if (!invRes.ok || !invData.id) {
      setSaving(false)
      toast.error(`Clean logged, but couldn't prepare the invoice: ${invData.error ?? 'unknown error'}`)
      onClose()
      router.refresh()
      return
    }

    // Load the default email so the Review & send modal opens pre-filled.
    const draftRes = await fetch(`/api/invoices/${invData.id}/send`)
    const draft = await draftRes.json().catch(() => null)
    setSaving(false)
    if (!draftRes.ok || !draft) {
      toast.warning(`Clean logged and invoice saved as a draft — open the invoice to send it. (${draft?.error ?? 'preview unavailable'})`)
      onClose()
      router.refresh()
      return
    }
    setInvoiceId(invData.id)
    setEmailDraft(draft)
  }

  // Send the reviewed invoice email via the standard invoice send route (same
  // path the invoice detail page uses), which finalises the invoice number.
  async function sendInvoice(subject: string, message: string, cc: string) {
    if (!invoiceId) return
    setSaving(true)
    const res = await fetch(`/api/invoices/${invoiceId}/send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, message, cc }),
    })
    const data = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) { toast.error(data?.error ? `Sending failed: ${data.error}` : 'Sending failed — invoice kept as a draft'); return }
    toast.success(`Invoice emailed to ${contactEmail}`)
    onClose()
    router.refresh()
  }

  // Closing the preview WITHOUT sending: the clean is logged and the draft
  // invoice is saved, so exit cleanly and point the user to it.
  function closePreview() {
    toast.message('Invoice saved as a draft — send it anytime from the invoice.')
    onClose()
    router.refresh()
  }

  // Clean logged + draft invoice ready → review the email and PDF before sending.
  if (emailDraft && invoiceId) {
    return (
      <SendEmailModal
        draft={emailDraft}
        sending={saving}
        onSend={sendInvoice}
        onClose={closePreview}
        previewUrl={`/api/invoices/${invoiceId}/preview`}
        pdfUrl={`/api/invoices/${invoiceId}/pdf`}
        documentLabel="invoice"
      />
    )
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
              <p style={{ color: C.muted, fontSize: 11, marginTop: 5 }}>
                {defaultDescription
                  ? 'Saved line for this client. Edit it here and the new wording is remembered.'
                  : 'Saved against this client so the next turnover pre-fills the same line.'}
              </p>
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, cursor: canInvoice ? 'pointer' : 'not-allowed' }}>
              <input
                type="checkbox" checked={invoiceNow && canInvoice} disabled={!canInvoice}
                onChange={e => setInvoiceNow(e.target.checked)}
                style={{ marginTop: 2, accentColor: C.sage }}
              />
              <span style={{ color: C.fg, fontSize: 13 }}>
                Invoice this clean
                <span style={{ display: 'block', color: C.muted, fontSize: 11, marginTop: 2 }}>
                  {canInvoice
                    ? `Preview the email and PDF, then send to ${contactEmail}`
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
              {saving ? 'Saving…' : invoiceNow && canInvoice ? 'Log & review invoice' : 'Log clean'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
