'use client'

import { useState } from 'react'
import { Plus, Pencil, Archive, ArchiveRestore, X, ShieldCheck } from 'lucide-react'

// The tenant's own TAC/MBS item library (SPEC §9).
//
// It lives in the catalogue rather than Settings because it is the same kind
// of object as the price book — codes and rates you pick from while building a
// document, edited as you learn TAC's codes — not set-and-forget config.
//
// Items are ARCHIVED, never deleted: invoices already sent to the TAC cite the
// code, so it has to stay resolvable.

const C = {
  navy: '#2C3E50', sage: '#76A58F', cream: '#F5F0EB',
  fg: '#1C2A35', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
}

const inp: React.CSSProperties = {
  width: '100%', backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.15)',
  borderRadius: 0, color: C.fg, fontSize: 13, padding: '8px 10px', outline: 'none',
}
const labelSt: React.CSSProperties = {
  color: C.muted, fontSize: 9, letterSpacing: '0.15em',
  textTransform: 'uppercase', display: 'block', marginBottom: 6,
}

export interface TacItem {
  id: string
  code: string
  description: string
  rate: number
  unit: 'hours' | 'qty'
  tax_treatment: 'gst' | 'gst_free' | 'input_taxed'
  active: boolean
  notes: string | null
}

const fmt = (n: number) =>
  `$${Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const emptyForm = {
  code: '', description: '', rate: '',
  unit: 'hours' as 'hours' | 'qty',
  tax_treatment: 'gst_free' as TacItem['tax_treatment'],
  notes: '',
}

export function TacItemsSection({
  initialItems, canManage, showArchived,
}: {
  initialItems: TacItem[]
  canManage: boolean
  showArchived: boolean
}) {
  const [items, setItems] = useState<TacItem[]>(initialItems)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<TacItem | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const visible = items.filter(i => showArchived || i.active)

  function openCreate() { setEditing(null); setForm(emptyForm); setError(''); setShowModal(true) }
  function openEdit(i: TacItem) {
    setEditing(i)
    setForm({
      code: i.code, description: i.description, rate: String(i.rate),
      unit: i.unit, tax_treatment: i.tax_treatment, notes: i.notes ?? '',
    })
    setError(''); setShowModal(true)
  }

  async function save() {
    if (!form.code.trim()) { setError('Enter the TAC or MBS item number'); return }
    if (!form.description.trim()) { setError('Enter a description of the service'); return }
    const rate = parseFloat(form.rate)
    if (isNaN(rate) || rate < 0) { setError('Enter a valid rate'); return }

    setSaving(true); setError('')
    try {
      const body = {
        code: form.code.trim(), description: form.description.trim(), rate,
        unit: form.unit, tax_treatment: form.tax_treatment,
        notes: form.notes.trim() || null,
      }
      const res = await fetch(editing ? `/api/tac-items/${editing.id}` : '/api/tac-items', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to save')
      setItems(prev => editing ? prev.map(i => i.id === editing.id ? data : i) : [...prev, data])
      setShowModal(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(i: TacItem) {
    const res = await fetch(`/api/tac-items/${i.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !i.active }),
    })
    if (res.ok) {
      const data = await res.json()
      setItems(prev => prev.map(x => x.id === i.id ? data : x))
    }
  }

  return (
    <section>
      <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
        <div className="flex items-center gap-2">
          <ShieldCheck style={{ width: 13, height: 13, color: '#2563eb' }} />
          <h2 style={{ color: C.navy, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase' }}>TAC item numbers</h2>
          <span style={{ color: C.muted, fontSize: 11 }}>({visible.length})</span>
        </div>
        {canManage && (
          <button onClick={openCreate}
            style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '5px 12px', fontSize: 10, letterSpacing: '0.08em', cursor: 'pointer' }}
            className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity">
            <Plus style={{ width: 12, height: 12 }} />Add TAC item
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <div style={{ border: `1px solid ${C.border}`, backgroundColor: '#fff', padding: '32px 24px', textAlign: 'center' }}>
          <p style={{ color: C.muted, fontSize: 13 }}>No TAC items yet</p>
          <p style={{ color: C.muted, fontSize: 11, marginTop: 6 }}>
            Add the codes and rates from your TAC fee schedule as you use them. They become pickable on a TAC invoice line.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {visible.map(i => (
            <div key={i.id} style={{ border: `1px solid ${C.border}`, backgroundColor: '#fff', padding: 16, opacity: i.active ? 1 : 0.5 }}>
              <div className="flex items-start justify-between gap-2">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span style={{ fontSize: 10, letterSpacing: '0.08em', padding: '2px 6px', backgroundColor: 'rgba(37,99,235,0.08)', color: '#2563eb' }}>{i.code}</span>
                    {i.tax_treatment === 'gst_free' && (
                      <span style={{ fontSize: 9, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.muted }}>GST-free</span>
                    )}
                  </div>
                  <p style={{ color: C.navy, fontWeight: 500, fontSize: 13, marginTop: 6 }}>{i.description}</p>
                  {i.notes && <p style={{ color: C.muted, fontSize: 11, marginTop: 4 }} className="line-clamp-2">{i.notes}</p>}
                </div>
                {canManage && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => openEdit(i)} style={{ color: C.muted, width: 26, height: 26 }} className="flex items-center justify-center hover:text-[#2C3E50] transition-colors">
                      <Pencil style={{ width: 12, height: 12 }} />
                    </button>
                    <button onClick={() => toggleActive(i)} title={i.active ? 'Archive' : 'Restore'} style={{ color: C.muted, width: 26, height: 26 }} className="flex items-center justify-center hover:text-[#b45309] transition-colors">
                      {i.active ? <Archive style={{ width: 12, height: 12 }} /> : <ArchiveRestore style={{ width: 12, height: 12 }} />}
                    </button>
                  </div>
                )}
              </div>
              <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontFamily: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)", color: C.sage, fontSize: 18 }}>{fmt(i.rate)}</span>
                <span style={{ color: C.muted, fontSize: 11 }}>per {i.unit === 'hours' ? 'hour' : 'item'}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, backgroundColor: 'rgba(28,42,53,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 440, boxShadow: '0 20px 60px rgba(44,62,80,0.15)' }}>
            <div style={{ borderBottom: `1px solid ${C.border}`, padding: '16px 20px' }} className="flex items-center justify-between">
              <h3 style={{ color: C.navy, fontSize: 16, fontWeight: 400 }}>{editing ? 'Edit TAC item' : 'Add TAC item'}</h3>
              <button onClick={() => setShowModal(false)} style={{ color: C.muted, width: 28, height: 28 }} className="flex items-center justify-center hover:text-[#2C3E50] transition-colors">
                <X style={{ width: 16, height: 16 }} />
              </button>
            </div>
            <div style={{ padding: 20 }} className="space-y-4">
              <div>
                <label style={labelSt}>TAC or MBS item number *</label>
                <input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value }))} placeholder="e.g. HH01" style={inp} className="focus:border-[#76A58F]" />
              </div>
              <div>
                <label style={labelSt}>Description *</label>
                <input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="As worded in the TAC fee schedule" style={inp} className="focus:border-[#76A58F]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label style={labelSt}>Rate *</label>
                  <div style={{ position: 'relative' }}>
                    <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: C.muted, fontSize: 13 }}>$</span>
                    <input value={form.rate} onChange={e => setForm(f => ({ ...f, rate: e.target.value }))} placeholder="0.00" type="number" min="0" step="0.01" style={{ ...inp, paddingLeft: 22 }} className="focus:border-[#76A58F]" />
                  </div>
                </div>
                <div>
                  <label style={labelSt}>Charged per</label>
                  <select value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value as 'hours' | 'qty' }))} style={inp}>
                    <option value="hours">Hour</option>
                    <option value="qty">Item / quantity</option>
                  </select>
                </div>
              </div>
              <div>
                <label style={labelSt}>GST</label>
                <select value={form.tax_treatment} onChange={e => setForm(f => ({ ...f, tax_treatment: e.target.value as TacItem['tax_treatment'] }))} style={inp}>
                  <option value="gst_free">GST-free (usual for TAC services)</option>
                  <option value="gst">GST 10%</option>
                  <option value="input_taxed">Input taxed</option>
                </select>
              </div>
              <div>
                <label style={labelSt}>Notes (optional)</label>
                <input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="e.g. weekday rate only" style={inp} className="focus:border-[#76A58F]" />
              </div>
              {error && <p style={{ color: '#dc2626', fontSize: 12 }}>{error}</p>}
            </div>
            <div style={{ borderTop: `1px solid ${C.border}`, padding: '14px 20px', display: 'flex', gap: 10 }}>
              <button onClick={() => setShowModal(false)} style={{ flex: 1, padding: '8px 0', border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: C.cream, fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', cursor: 'pointer' }} className="hover:opacity-80 transition-opacity">Cancel</button>
              <button onClick={save} disabled={saving} style={{ flex: 1, padding: '8px 0', backgroundColor: C.navy, color: '#fff', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', cursor: 'pointer' }} className="hover:opacity-80 transition-opacity disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
