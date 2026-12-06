'use client'

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { ChevronDown, MapPin, Plus } from 'lucide-react'
import { AU_STATES } from '@/lib/validation/common'
import {
  propertyToServiceAddress,
  type ServiceAddress,
  type ServiceAddressSelection,
} from '@/lib/address'

const C = {
  navy: '#2C3E50', sage: '#76A58F', fg: '#1C2A35', muted: '#74808B',
  border: 'rgba(44,62,80,0.09)', cream: '#F5F0EB',
}

const inp: React.CSSProperties = {
  backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.15)',
  borderRadius: 0, color: C.fg, fontSize: 13, padding: '7px 10px', outline: 'none', width: '100%',
}
const labelSt: React.CSSProperties = {
  color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', display: 'block', marginBottom: 6,
}

interface PropertyRow {
  id: string
  label: string | null
  address_line1: string
  address_line2: string | null
  suburb: string
  state: string
  postcode: string
}
interface ContactAddr {
  address_line1: string | null
  address_line2: string | null
  suburb: string | null
  state: string | null
  postcode: string | null
}

const EMPTY: ServiceAddress = { label: null, line1: '', line2: null, suburb: '', state: 'VIC', postcode: '' }

function shortLine(a: { line1?: string | null; address_line1?: string | null; suburb?: string | null }) {
  return [a.line1 ?? a.address_line1, a.suburb].map(s => (s ?? '').trim()).filter(Boolean).join(', ')
}

// Choose which address a quote/invoice uses: the client's default address, one
// of their saved properties, or a one-off address (optionally saved for reuse).
// Fully controlled — the parent owns the ServiceAddressSelection and persists it.
export function AddressPicker({
  contactId, value, onChange, disabled,
}: {
  contactId: string
  value: ServiceAddressSelection
  onChange: (v: ServiceAddressSelection) => void
  disabled?: boolean
}) {
  const supabase = createClient()
  const [open, setOpen] = useState(false)
  const [properties, setProperties] = useState<PropertyRow[]>([])
  const [contactAddr, setContactAddr] = useState<ContactAddr | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)

  // Load the client's saved properties + their default address whenever the
  // selected client changes. Data-only fetch; selection is reset by the parent.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (!contactId) { setProperties([]); setContactAddr(null); return }
      const [{ data: props }, { data: contact }] = await Promise.all([
        supabase.from('properties')
          .select('id, label, address_line1, address_line2, suburb, state, postcode')
          .eq('contact_id', contactId).order('created_at', { ascending: true }),
        supabase.from('contacts')
          .select('address_line1, address_line2, suburb, state, postcode')
          .eq('id', contactId).single(),
      ])
      if (cancelled) return
      setProperties(props ?? [])
      setContactAddr(contact ?? null)
    })()
    return () => { cancelled = true }
  }, [contactId, supabase])

  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [])

  const sa = value.service_address
  const matchedProperty = value.property_id ? properties.find(p => p.id === value.property_id) : undefined
  const mode: 'default' | 'oneoff' | 'property' =
    sa == null && !value.property_id ? 'default' : matchedProperty ? 'property' : 'oneoff'

  function selectDefault() {
    onChange({ property_id: null, service_address: null, save_new: false })
    setOpen(false)
  }
  function selectProperty(p: PropertyRow) {
    onChange({ property_id: p.id, service_address: propertyToServiceAddress(p), save_new: false })
    setOpen(false)
  }
  function selectOneoff() {
    if (mode !== 'oneoff') onChange({ property_id: null, service_address: { ...EMPTY }, save_new: false })
    setOpen(false)
  }
  function updateField(field: keyof ServiceAddress, val: string) {
    onChange({
      property_id: null,
      service_address: { ...(sa ?? EMPTY), [field]: val },
      save_new: value.save_new,
    })
  }

  const summary = (() => {
    if (mode === 'default') {
      return contactAddr?.address_line1
        ? { title: "Client's own address", sub: shortLine(contactAddr) }
        : { title: "Client's own address", sub: 'No address on file' }
    }
    if (mode === 'property' && matchedProperty) {
      return { title: matchedProperty.label || 'Saved address', sub: shortLine(matchedProperty) }
    }
    return { title: 'Another site', sub: sa?.line1 ? shortLine(sa) : 'Enter the site address below' }
  })()

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button type="button" onClick={() => !disabled && setOpen(o => !o)} disabled={disabled}
        style={{ ...inp, display: 'flex', alignItems: 'center', gap: 10, cursor: disabled ? 'default' : 'pointer', textAlign: 'left' }}
        className={disabled ? '' : 'hover:border-[rgba(44,62,80,0.3)] transition-colors'}>
        <MapPin style={{ width: 15, height: 15, color: C.sage, flexShrink: 0 }} />
        <span style={{ minWidth: 0, flex: 1 }}>
          <span style={{ display: 'block', color: C.navy, fontSize: 13, fontWeight: 500 }} className="truncate">{summary.title}</span>
          {summary.sub && <span style={{ display: 'block', color: C.muted, fontSize: 11 }} className="truncate">{summary.sub}</span>}
        </span>
        {!disabled && <ChevronDown style={{ width: 14, height: 14, color: C.muted, flexShrink: 0 }} />}
      </button>

      {open && !disabled && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, marginTop: 2,
          backgroundColor: '#fff', border: `1px solid ${C.border}`, boxShadow: '0 4px 20px rgba(44,62,80,0.12)',
          maxHeight: 280, overflowY: 'auto',
        }}>
          <button type="button" onClick={selectDefault}
            style={{ width: '100%', display: 'block', padding: '9px 14px', background: mode === 'default' ? C.cream : 'transparent', border: 'none', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', textAlign: 'left' }}>
            <span style={{ display: 'block', color: C.navy, fontSize: 13 }}>Client&apos;s own address</span>
            {contactAddr?.address_line1
              ? <span style={{ display: 'block', color: C.muted, fontSize: 11 }} className="truncate">{shortLine(contactAddr)}</span>
              : <span style={{ display: 'block', color: C.muted, fontSize: 11 }}>No address on file</span>}
          </button>
          {properties.map(p => (
            <button key={p.id} type="button" onClick={() => selectProperty(p)}
              style={{ width: '100%', display: 'block', padding: '9px 14px', background: value.property_id === p.id ? C.cream : 'transparent', border: 'none', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', textAlign: 'left' }}>
              <span style={{ display: 'block', color: C.navy, fontSize: 13 }} className="truncate">{p.label || 'Saved address'}</span>
              <span style={{ display: 'block', color: C.muted, fontSize: 11 }} className="truncate">{shortLine(p)}</span>
            </button>
          ))}
          <button type="button" onClick={selectOneoff}
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 6, padding: '9px 14px', background: mode === 'oneoff' ? C.cream : 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', color: C.sage, fontSize: 13 }}>
            <Plus style={{ width: 13, height: 13 }} />Another site — enter an address
          </button>
        </div>
      )}

      {mode === 'oneoff' && (
        <div style={{ marginTop: 10, padding: 14, border: `1px solid ${C.border}`, background: '#FAFAF8' }} className="space-y-3">
          <div>
            <label style={labelSt}>Label (optional)</label>
            <input value={sa?.label ?? ''} onChange={e => updateField('label', e.target.value)} placeholder="e.g. Airbnb — Unit 3" style={inp} />
          </div>
          <div>
            <label style={labelSt}>Street address</label>
            <input value={sa?.line1 ?? ''} onChange={e => updateField('line1', e.target.value)} placeholder="123 Example St" style={inp} />
          </div>
          <div>
            <label style={labelSt}>Address line 2 (optional)</label>
            <input value={sa?.line2 ?? ''} onChange={e => updateField('line2', e.target.value)} placeholder="Unit / building" style={inp} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 8 }}>
            <div>
              <label style={labelSt}>Suburb</label>
              <input value={sa?.suburb ?? ''} onChange={e => updateField('suburb', e.target.value)} style={inp} />
            </div>
            <div>
              <label style={labelSt}>State</label>
              <select value={sa?.state ?? 'VIC'} onChange={e => updateField('state', e.target.value)} style={inp}>
                {AU_STATES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label style={labelSt}>Postcode</label>
              <input value={sa?.postcode ?? ''} onChange={e => updateField('postcode', e.target.value)} inputMode="numeric" maxLength={4} style={inp} />
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: C.fg, fontSize: 12 }}>
            <input type="checkbox" checked={value.save_new} onChange={e => onChange({ ...value, save_new: e.target.checked })} />
            Save to this client&apos;s addresses for next time
          </label>
          <p style={{ color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
            This applies to this document only — the client&apos;s own address is left alone.
          </p>
        </div>
      )}
    </div>
  )
}
