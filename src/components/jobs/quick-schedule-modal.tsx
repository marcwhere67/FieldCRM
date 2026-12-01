'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { X, CalendarPlus } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { melbourneDateOnly } from '@/lib/format'
import { melbourneToUtcISO, type Frequency } from '@/lib/recurring'
import { ContactPicker, type PickerContact } from '@/components/contacts/contact-picker'

interface TeamMember { id: string; full_name: string }
interface Property { id: string; address_line1: string; suburb: string; state: string; contact_id: string }

const CLEAN_TYPES: { value: string; label: string }[] = [
  { value: '', label: 'None' },
  { value: 'regular', label: 'Regular Clean' },
  { value: 'deep', label: 'Deep Clean' },
  { value: 'airbnb', label: 'Airbnb / Turnover' },
  { value: 'end_of_lease', label: 'End of Lease Clean' },
  { value: 'builders', label: 'Builders Clean' },
  { value: 'quote_visit', label: 'Quote Visit (new enquiry)' },
]

// '' means one-off — handled as a plain job insert, same as before this field existed.
const FREQUENCIES: { value: Frequency | ''; label: string }[] = [
  { value: '', label: "Doesn't repeat" },
  { value: 'weekly', label: 'Weekly' },
  { value: 'fortnightly', label: 'Fortnightly' },
  { value: 'four_weekly', label: 'Every 4 weeks' },
  { value: 'monthly', label: 'Monthly' },
]

const C = {
  navy: '#2C3E50', sage: '#76A58F', cream: '#F5F0EB', fg: '#1C2A35',
  muted: '#74808B', border: 'rgba(44,62,80,0.12)', serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}
const inp: React.CSSProperties = { backgroundColor: '#fff', border: `1px solid ${C.border}`, color: C.fg, fontSize: 13, height: 38, width: '100%', padding: '0 10px', outline: 'none' }
const label: React.CSSProperties = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 6, display: 'block' }

export function QuickScheduleButton({ orgId, contacts, teamMembers, initialContactId, initialCleanType, label = 'Schedule Job' }: {
  orgId: string; contacts: PickerContact[]; teamMembers: TeamMember[]
  // Pre-fill + lock the client to one contact (e.g. "Book Quote Visit" from
  // that contact's own page) and/or default the Service picker.
  initialContactId?: string
  initialCleanType?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        style={{ backgroundColor: C.navy, color: '#fff', letterSpacing: '0.1em' }}
        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs uppercase font-normal transition-all hover:opacity-80 active:scale-[0.98]"
      >
        {label}
      </button>
      {open && (
        <QuickScheduleModal
          orgId={orgId} contacts={contacts} teamMembers={teamMembers}
          initialContactId={initialContactId} initialCleanType={initialCleanType}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

export function QuickScheduleModal({ orgId, contacts, teamMembers, initialContactId, initialCleanType, onClose }: {
  orgId: string; contacts: PickerContact[]; teamMembers: TeamMember[]
  initialContactId?: string; initialCleanType?: string
  onClose: () => void
}) {
  const router = useRouter()
  const supabase = createClient()

  // Pre-filled from a specific contact's own page — the client is already
  // known, so lock it instead of showing the picker/new-contact toggle.
  const lockedContact = initialContactId ? contacts.find(c => c.id === initialContactId) : undefined

  const [contactId, setContactId] = useState(initialContactId ?? '')
  const [properties, setProperties] = useState<Property[]>([])
  const [propertyId, setPropertyId] = useState('')
  // For a brand-new enquiry that isn't in the CRM yet — mainly for booking a
  // Quote Visit on the spot, but available regardless of Service picked.
  const [newContactMode, setNewContactMode] = useState(false)
  const [newFirst, setNewFirst] = useState('')
  const [newLast, setNewLast] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newAddr1, setNewAddr1] = useState('')
  const [newSuburb, setNewSuburb] = useState('')
  const [newState, setNewState] = useState('')
  const [newPostcode, setNewPostcode] = useState('')
  const [date, setDate] = useState(melbourneDateOnly())
  const [time, setTime] = useState('09:00')
  const [duration, setDuration] = useState(120)
  const [cleanType, setCleanType] = useState(initialCleanType ?? '')
  const [assignedTo, setAssignedTo] = useState('')
  const [frequency, setFrequency] = useState<Frequency | ''>('')
  const [backToBack, setBackToBack] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!contactId) { setProperties([]); setPropertyId(''); return }
    supabase.from('properties').select('id, address_line1, suburb, state, contact_id')
      .eq('org_id', orgId).eq('contact_id', contactId)
      .then(({ data }) => {
        const list = data ?? []
        setProperties(list)
        // A single property is the obvious choice — pick it silently so the
        // field only ever surfaces when there's a real decision to make.
        setPropertyId(list.length === 1 ? list[0].id : '')
      })
  }, [contactId, orgId, supabase])

  async function save() {
    if (newContactMode) {
      if (!newFirst.trim()) { toast.error("Enter the new client's name"); return }
    } else if (!contactId) {
      toast.error('Pick a client'); return
    }
    if (!date) { toast.error('Pick a date'); return }
    setSaving(true)

    // New enquiry not in the CRM yet — create the contact (and a property if
    // an address was given) before the job itself, so this flow needs no
    // separate "add contact" trip first. Local vars (not state) since we need
    // the fresh id immediately below, in this same call.
    let effectiveContactId = contactId
    let effectivePropertyId = propertyId
    let newContactName = ''
    if (newContactMode) {
      const { data: newContact, error: contactErr } = await supabase.from('contacts').insert({
        org_id: orgId, first_name: newFirst.trim(), last_name: newLast.trim() || '',
        phone: newPhone.trim() || null, email: newEmail.trim() || null, status: 'lead',
      }).select('id').single()
      if (contactErr || !newContact) { toast.error("Couldn't save the new client"); setSaving(false); return }
      effectiveContactId = newContact.id
      newContactName = [newFirst.trim(), newLast.trim()].filter(Boolean).join(' ')

      if (newAddr1.trim()) {
        const { data: newProp, error: propErr } = await supabase.from('properties').insert({
          org_id: orgId, contact_id: effectiveContactId, label: 'Other',
          address_line1: newAddr1.trim(), suburb: newSuburb.trim(), state: newState.trim(), postcode: newPostcode.trim(),
        }).select('id').single()
        if (propErr) { toast.error(`Client saved, but couldn't save the address: ${propErr.message}`) }
        else effectivePropertyId = newProp?.id ?? ''
      }
    }

    const contact = newContactMode ? null : contacts.find(c => c.id === effectiveContactId)
    const cleanLabel = CLEAN_TYPES.find(c => c.value === cleanType)?.label?.replace(/\s*\(.*\)$/, '')
    const clientName = newContactMode ? newContactName : [contact?.first_name, contact?.last_name].filter(Boolean).join(' ')
    const title = `${cleanLabel ?? 'Clean'} — ${clientName}`
    // Only meaningful for airbnb turnovers — ignore a stale toggle if the
    // service type was switched away from Airbnb after it was set.
    const isBackToBack = cleanType === 'airbnb' && backToBack

    if (frequency) {
      // Recurring — hand off to the existing agreements endpoint, which both
      // saves the cadence and generates the upcoming jobs (today's included)
      // immediately, so it lands on the schedule without waiting for the
      // overnight cron.
      try {
        const res = await fetch('/api/agreements', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title, contact_id: effectiveContactId, property_id: effectivePropertyId || null, frequency,
            anchor_date: date, first_visit_date: null, start_time: time || '09:00', duration_minutes: duration || 120,
            end_date: null, instructions: null,
            assigned_users: assignedTo ? [assignedTo] : [],
            line_items: [],
            clean_type: cleanType || null,
            is_back_to_back: isBackToBack,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Failed to set up recurring service')
        const freqLabel = FREQUENCIES.find(f => f.value === frequency)?.label.toLowerCase()
        toast.success(`${title} set up — repeats ${freqLabel}`)
        onClose()
        router.refresh()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to set up recurring service')
      } finally {
        setSaving(false)
      }
      return
    }

    const startISO = melbourneToUtcISO(date, time || '09:00')
    const endISO = new Date(new Date(startISO).getTime() + (duration || 120) * 60000).toISOString()

    const { data, error } = await supabase.from('jobs').insert({
      org_id: orgId,
      contact_id: effectiveContactId,
      property_id: effectivePropertyId || null,
      title,
      job_type: 'one_off',
      status: 'scheduled',
      scheduled_start: startISO,
      scheduled_end: endISO,
      assigned_users: assignedTo ? [assignedTo] : [],
      clean_type: cleanType || null,
      is_back_to_back: isBackToBack,
    }).select('id').single()

    setSaving(false)
    if (error) { toast.error('Failed to schedule job'); return }

    if (assignedTo) {
      fetch(`/api/jobs/${data.id}/notify`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'created' }),
      }).catch(() => {})
    }

    toast.success(`${title} scheduled`)
    onClose()
    router.refresh()
  }

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.45)', zIndex: 60 }}
      className="flex items-center justify-center p-4">
      <div onClick={e => e.stopPropagation()}
        style={{ backgroundColor: C.cream, border: `1px solid ${C.border}`, width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ borderBottom: `1px solid ${C.border}`, padding: '16px 20px' }} className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarPlus className="w-4 h-4" style={{ color: C.sage }} />
            <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 18, fontWeight: 300 }}>Schedule Job</p>
          </div>
          <button onClick={onClose} style={{ color: C.muted }} className="hover:opacity-70"><X className="w-4 h-4" /></button>
        </div>

        <div style={{ padding: 20 }} className="space-y-4">
          <div>
            <div className="flex items-center justify-between" style={{ marginBottom: 6 }}>
              <span style={{ ...label, marginBottom: 0 }}>Client *</span>
              {!lockedContact && (
                <button type="button" onClick={() => setNewContactMode(m => !m)}
                  style={{ color: C.sage, fontSize: 11 }} className="uppercase hover:opacity-70">
                  {newContactMode ? 'Use existing client' : '+ New client'}
                </button>
              )}
            </div>
            {lockedContact ? (
              <div style={{ ...inp, display: 'flex', alignItems: 'center', backgroundColor: '#EDE8E2', color: C.muted }}>
                {lockedContact.first_name} {lockedContact.last_name}
              </div>
            ) : newContactMode ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input value={newFirst} onChange={e => setNewFirst(e.target.value)} placeholder="First name *" style={inp} />
                  <input value={newLast} onChange={e => setNewLast(e.target.value)} placeholder="Last name" style={inp} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input value={newPhone} onChange={e => setNewPhone(e.target.value)} placeholder="Phone" style={inp} />
                  <input value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="Email" style={inp} />
                </div>
                <input value={newAddr1} onChange={e => setNewAddr1(e.target.value)} placeholder="Address (where to visit)" style={inp} />
                <div className="grid grid-cols-3 gap-2">
                  <input value={newSuburb} onChange={e => setNewSuburb(e.target.value)} placeholder="Suburb" style={inp} />
                  <input value={newState} onChange={e => setNewState(e.target.value)} placeholder="State" style={inp} />
                  <input value={newPostcode} onChange={e => setNewPostcode(e.target.value)} placeholder="Postcode" style={inp} />
                </div>
              </div>
            ) : (
              <ContactPicker contacts={contacts} value={contactId} onChange={setContactId} placeholder="Search clients..." />
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <span style={label}>Date *</span>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} style={inp} />
            </div>
            <div>
              <span style={label}>Start time</span>
              <input type="time" value={time} onChange={e => setTime(e.target.value)} style={inp} />
            </div>
            <div>
              <span style={label}>Duration (min)</span>
              <input type="number" min={15} step={15} value={duration}
                onChange={e => setDuration(Number(e.target.value) || 120)} style={inp} />
            </div>
          </div>

          <div>
            <span style={label}>Repeats</span>
            <select value={frequency} onChange={e => setFrequency(e.target.value as Frequency | '')} style={inp}>
              {FREQUENCIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
            </select>
          </div>

          {properties.length > 1 && (
            <div>
              <span style={label}>Property</span>
              <select value={propertyId} onChange={e => setPropertyId(e.target.value)} style={inp}>
                <option value="">Select a property</option>
                {properties.map(p => <option key={p.id} value={p.id}>{p.address_line1}, {p.suburb} {p.state}</option>)}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span style={label}>Service</span>
              <select value={cleanType} onChange={e => setCleanType(e.target.value)} style={inp}>
                {CLEAN_TYPES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <span style={label}>Assigned to</span>
              <select value={assignedTo} onChange={e => setAssignedTo(e.target.value)} style={inp}>
                <option value="">Unassigned</option>
                {teamMembers.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}
              </select>
            </div>
          </div>

          {cleanType === 'airbnb' && (
            <div>
              <span style={label}>Back-to-back booking?</span>
              <div className="flex gap-2">
                {[{ value: false, label: 'No' }, { value: true, label: 'Yes' }].map(opt => (
                  <button key={String(opt.value)} type="button" onClick={() => setBackToBack(opt.value)}
                    style={backToBack === opt.value
                      ? { backgroundColor: C.navy, color: '#fff', borderColor: C.navy }
                      : { backgroundColor: '#fff', color: C.fg, border: `1px solid ${C.border}` }}
                    className="flex-1 h-9 text-xs uppercase tracking-wide transition-colors">
                    {opt.label}
                  </button>
                ))}
              </div>
              <p style={{ color: C.muted, fontSize: 11, marginTop: 6 }}>
                No buffer between checkout and the next check-in — flags it on the job for whoever&apos;s cleaning.
              </p>
            </div>
          )}
        </div>

        <div style={{ borderTop: `1px solid ${C.border}`, padding: '12px 20px' }} className="flex items-center justify-end gap-2">
          <button onClick={onClose} disabled={saving}
            style={{ border: `1px solid ${C.border}`, backgroundColor: '#fff', color: '#4A5A65', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
            className="uppercase hover:opacity-80 disabled:opacity-40">Cancel</button>
          <button onClick={save} disabled={saving}
            style={{ backgroundColor: C.navy, color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
            className="uppercase hover:opacity-80 disabled:opacity-40">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  )
}
