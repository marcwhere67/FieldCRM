'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { X } from 'lucide-react'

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

export interface EditableContact {
  id: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  company_name: string | null
  address_line1: string | null
  suburb: string | null
  state: string | null
  postcode: string | null
  status: string
  source: string | null
  assigned_to: string | null
  pipeline_stage_id: string | null
  notes: string | null
  // Insurer billing — TAC (SPEC §9).
  tac_claim_number?: string | null
  date_of_birth?: string | null
  tac_date_of_accident?: string | null
  quote_email?: string | null
  invoice_email?: string | null
  cc_email?: string | null
}

// Edit form for an existing contact. Mirrors the field set of
// new-contact-form.tsx so creating and editing stay consistent; saves through
// PATCH /api/contacts/[id] (Zod-validated) rather than a raw client update.
export function EditContactModal({
  contact, pipelineStages, teamMembers, onClose,
}: {
  contact: EditableContact
  pipelineStages: { id: string; name: string }[]
  teamMembers: { id: string; full_name: string }[]
  onClose: () => void
}) {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    first_name: contact.first_name ?? '',
    last_name: contact.last_name ?? '',
    email: contact.email ?? '',
    phone: contact.phone ?? '',
    company_name: contact.company_name ?? '',
    address_line1: contact.address_line1 ?? '',
    suburb: contact.suburb ?? '',
    state: contact.state ?? '',
    postcode: contact.postcode ?? '',
    status: contact.status ?? 'active',
    source: contact.source ?? '',
    assigned_to: contact.assigned_to ?? '',
    pipeline_stage_id: contact.pipeline_stage_id ?? '',
    notes: contact.notes ?? '',
    tac_claim_number: contact.tac_claim_number ?? '',
    date_of_birth: contact.date_of_birth ?? '',
    tac_date_of_accident: contact.tac_date_of_accident ?? '',
    quote_email: contact.quote_email ?? '',
    invoice_email: contact.invoice_email ?? '',
    cc_email: contact.cc_email ?? '',
  })

  function set(field: keyof typeof form, value: string) {
    setForm(f => ({ ...f, [field]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.first_name.trim()) { toast.error('First name is required'); return }
    if (!form.last_name.trim()) { toast.error('Last name is required'); return }

    setSaving(true)
    const res = await fetch(`/api/contacts/${contact.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    })
    const data = await res.json().catch(() => ({}))
    setSaving(false)

    if (!res.ok) { toast.error(data.error ?? 'Failed to save contact'); return }
    toast.success('Contact updated')
    onClose()
    router.refresh()
  }

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 620, maxHeight: '92vh', overflowY: 'auto' }}>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, backgroundColor: '#fff', zIndex: 1 }}>
          <h2 style={{ fontFamily: C.serif, color: C.navy, fontSize: 20, fontWeight: 400 }}>Edit contact</h2>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.muted }}>
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ padding: 20 }} className="space-y-5">
            <Section title="Basic Information">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div><span style={labelSt}>First name *</span><input value={form.first_name} onChange={e => set('first_name', e.target.value)} required style={inp} /></div>
                <div><span style={labelSt}>Last name *</span><input value={form.last_name} onChange={e => set('last_name', e.target.value)} required style={inp} /></div>
              </div>
              <div><span style={labelSt}>Email</span><input type="email" value={form.email} onChange={e => set('email', e.target.value)} placeholder="jane@example.com" style={inp} /></div>
              <div><span style={labelSt}>Phone</span><input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+61 4xx xxx xxx" style={inp} /></div>
              <div><span style={labelSt}>Company</span><input value={form.company_name} onChange={e => set('company_name', e.target.value)} placeholder="Acme Pty Ltd" style={inp} /></div>
            </Section>

            <Section title="Address">
              <div><span style={labelSt}>Street address</span><input value={form.address_line1} onChange={e => set('address_line1', e.target.value)} placeholder="123 Main St" style={inp} /></div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div><span style={labelSt}>Suburb</span><input value={form.suburb} onChange={e => set('suburb', e.target.value)} placeholder="Richmond" style={inp} /></div>
                <div>
                  <span style={labelSt}>State</span>
                  <select value={form.state} onChange={e => set('state', e.target.value)} style={inp}>
                    <option value="">—</option>
                    {['VIC', 'NSW', 'QLD', 'WA', 'SA', 'TAS', 'ACT', 'NT'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div><span style={labelSt}>Postcode</span><input value={form.postcode} onChange={e => set('postcode', e.target.value)} placeholder="3000" style={inp} /></div>
              </div>
            </Section>

            {/* Builders often want quotes with the estimator or site manager
                and invoices with accounts payable. Blank = use the main email,
                which is what every ordinary client does. */}
            <Section title="Where documents go (optional)">
              <p style={{ color: C.muted, fontSize: 11, marginTop: -4 }}>
                Leave blank to send everything to the main email above. Useful for builders who
                want quotes and invoices going to different people.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span style={labelSt}>Send quotes to</span>
                  <input type="email" value={form.quote_email} onChange={e => set('quote_email', e.target.value)} placeholder="estimating@builder.com.au" style={inp} />
                </div>
                <div>
                  <span style={labelSt}>Send invoices to</span>
                  <input type="email" value={form.invoice_email} onChange={e => set('invoice_email', e.target.value)} placeholder="accounts@builder.com.au" style={inp} />
                </div>
              </div>
              <div>
                <span style={labelSt}>Always CC</span>
                <input value={form.cc_email} onChange={e => set('cc_email', e.target.value)} placeholder="bob@builder.com.au, pm@builder.com.au" style={inp} />
              </div>
            </Section>

            {/* Only needed for clients whose work is billed to the TAC
                (SPEC §9). Blank for everyone else, and blank fields are
                stored as null rather than empty strings. */}
            <Section title="TAC claim (only if billed to TAC)">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <span style={labelSt}>TAC claim number</span>
                  <input value={form.tac_claim_number} onChange={e => set('tac_claim_number', e.target.value)} placeholder="2024-123456" style={inp} />
                </div>
                <div>
                  <span style={labelSt}>Date of birth</span>
                  <input type="date" value={form.date_of_birth} onChange={e => set('date_of_birth', e.target.value)} style={inp} />
                </div>
                <div>
                  <span style={labelSt}>Date of accident</span>
                  <input type="date" value={form.tac_date_of_accident} onChange={e => set('tac_date_of_accident', e.target.value)} style={inp} />
                </div>
              </div>
            </Section>

            <Section title="CRM">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span style={labelSt}>Status</span>
                  <select value={form.status} onChange={e => set('status', e.target.value)} style={inp}>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="lead">Lead</option>
                    <option value="prospect">Prospect</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
                <div>
                  <span style={labelSt}>Source</span>
                  <select value={form.source} onChange={e => set('source', e.target.value)} style={inp}>
                    <option value="">—</option>
                    {['Google', 'Facebook', 'Instagram', 'Referral', 'Manual', 'Website', 'Other'].map(s => <option key={s} value={s.toLowerCase()}>{s}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span style={labelSt}>Assigned to</span>
                  <select value={form.assigned_to} onChange={e => set('assigned_to', e.target.value)} style={inp}>
                    <option value="">Unassigned</option>
                    {teamMembers.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}
                  </select>
                </div>
                <div>
                  <span style={labelSt}>Pipeline stage</span>
                  <select value={form.pipeline_stage_id} onChange={e => set('pipeline_stage_id', e.target.value)} style={inp}>
                    <option value="">None</option>
                    {pipelineStages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <span style={labelSt}>Notes</span>
                <textarea value={form.notes} onChange={e => set('notes', e.target.value)}
                  placeholder="Any notes about this contact..." rows={3} style={{ ...inp, resize: 'vertical', lineHeight: 1.5 }} />
              </div>
            </Section>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '14px 20px', borderTop: `1px solid ${C.border}`, position: 'sticky', bottom: 0, backgroundColor: '#fff' }}>
            <button type="button" onClick={onClose} disabled={saving}
              style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: '#fff', padding: '9px 18px', fontSize: 11, letterSpacing: '0.08em', cursor: 'pointer' }}
              className="uppercase hover:opacity-80 transition-opacity">Cancel</button>
            <button type="submit" disabled={saving}
              style={{ backgroundColor: C.navy, color: '#fff', border: 'none', padding: '9px 20px', fontSize: 11, letterSpacing: '0.08em', cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.7 : 1 }}
              className="uppercase hover:opacity-90 transition-opacity">
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ border: `1px solid ${C.border}`, backgroundColor: '#fff' }}>
      <div style={{ borderBottom: `1px solid ${C.border}`, padding: '10px 16px' }}>
        <h3 style={{ color: C.navy, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 500 }}>{title}</h3>
      </div>
      <div style={{ padding: 16 }} className="space-y-4">{children}</div>
    </div>
  )
}
