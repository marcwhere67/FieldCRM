'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { formatCurrencyExact, melbourneDateOnly, formatDate } from '@/lib/format'
import { computeTotals, lineSubtotal, depositAmount as calcDeposit, roundMoney } from '@/lib/money'
import { melbourneToUtcISO } from '@/lib/recurring'
import { Plus, Trash2, ChevronLeft, Send, Save, Pencil, DoorOpen, Sparkles, CalendarCheck, ChevronDown, StickyNote } from 'lucide-react'
import { SendEmailModal, type EmailDraft } from '@/components/emails/send-email-modal'
import Link from 'next/link'
import { AiQuoteAssist } from '@/components/ai/ai-quote-assist'
import { RoomPickerModal } from './room-picker-modal'
import { ContactPicker } from '@/components/contacts/contact-picker'
import { AddressPicker } from '@/components/properties/address-picker'
import type { ServiceAddress, ServiceAddressSelection } from '@/lib/address'
import { QuotePhotos } from './quote-photos'

interface LineItem { service_id?: string; description: string; quantity: number; unit_price: number; tax_rate: number; subtotal: number; internal_note?: string }
interface CatalogueItem { id: string; name: string; description: string | null; unit_price: number; unit: string; tax_rate?: number; type?: 'service' | 'product'; category?: string | null }
interface Props {
  contacts: { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }[]
  services: { id: string; name: string; description: string | null; unit_price: number; unit: string; tax_rate: number }[]
  products?: CatalogueItem[]
  org: { name: string; abn: string | null; email: string | null; phone: string | null; address: string | null; default_payment_terms_days: number | null } | null
  orgId: string
  mode: 'new' | 'edit'
  initialLineItems?: LineItem[]
  initialCleanType?: string
  initialCleanFrequency?: string
  initialContactId?: string
  initialSource?: string
  quote?: {
    id: string; quote_number: string; contact_id?: string; line_items: LineItem[]
    notes_client: string | null; notes_internal: string | null; valid_until: string | null
    clean_type?: string | null
    clean_frequency?: string | null
    property_id?: string | null
    service_address?: ServiceAddress | null
    deposit_type?: string; deposit_value?: number; deposit_amount?: number
    internal_photos?: { path: string; name: string; uploaded_at: string }[]
    contacts?: { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }[] | { id: string; first_name: string; last_name: string; email: string | null; phone: string | null } | null
  }
  onCancel?: () => void
}

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
  serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

const inp: React.CSSProperties = {
  backgroundColor: '#fff', border: `1px solid rgba(44,62,80,0.15)`,
  borderRadius: 0, color: C.fg, fontSize: 13, padding: '7px 10px', outline: 'none', width: '100%',
}

const labelSt: React.CSSProperties = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', display: 'block', marginBottom: 6 }

export function QuoteBuilder({ contacts, services, products = [], org, orgId, mode, quote: existingQuote, initialLineItems, initialCleanType, initialCleanFrequency, initialContactId, initialSource, onCancel }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null)
  const [reviewQuoteId, setReviewQuoteId] = useState<string | null>(null)
  // Id of the draft once it's first saved in this session. Needed because a
  // "new" builder can save more than once without navigating away (Review &
  // send, then close the modal and save again) — without this we'd INSERT a
  // fresh draft every time instead of updating the one we already created.
  const [createdQuoteId, setCreatedQuoteId] = useState<string | null>(null)
  const [showRoomPicker, setShowRoomPicker] = useState(false)
  const existingContact = existingQuote?.contacts
    ? (Array.isArray(existingQuote.contacts) ? existingQuote.contacts[0] : existingQuote.contacts) : null
  const [contactId, setContactId] = useState(existingQuote?.contact_id ?? existingContact?.id ?? initialContactId ?? '')
  const [addressSel, setAddressSel] = useState<ServiceAddressSelection>({
    property_id: existingQuote?.property_id ?? null,
    service_address: existingQuote?.service_address ?? null,
    save_new: false,
  })

  // Switching client invalidates any previously chosen address/property.
  function changeContact(id: string) {
    setContactId(id)
    setAddressSel({ property_id: null, service_address: null, save_new: false })
  }
  // The discount is stored as a flagged line in the saved line_items (so the DB
  // total trigger nets it), but kept out of the editable services table — split
  // it off here on load.
  type SavedLine = LineItem & { is_discount?: boolean; discount_type?: 'none' | 'percentage' | 'fixed'; discount_value?: number }
  const rawInitLines = (existingQuote?.line_items ?? initialLineItems ?? []) as SavedLine[]
  const initDiscountLine = rawInitLines.find(l => l.is_discount)
  const [lineItems, setLineItems] = useState<LineItem[]>(rawInitLines.filter(l => !l.is_discount))
  const [discountType, setDiscountType] = useState<'none' | 'percentage' | 'fixed'>(initDiscountLine?.discount_type ?? 'none')
  const [discountValue, setDiscountValue] = useState<number>(initDiscountLine?.discount_value ?? 0)
  const [polishingIdx, setPolishingIdx] = useState<number | 'all' | null>(null)
  const [showNote, setShowNote] = useState<string | null>(null)
  const [notes, setNotes] = useState(existingQuote?.notes_client ?? '')
  const [internalNotes, setInternalNotes] = useState(existingQuote?.notes_internal ?? '')
  const [validDays, setValidDays] = useState(14)
  const [serviceSearch, setServiceSearch] = useState('')
  const [depositType, setDepositType] = useState<'none' | 'percentage' | 'fixed'>((existingQuote?.deposit_type as 'none' | 'percentage' | 'fixed') ?? 'none')
  const [depositValue, setDepositValue] = useState(existingQuote?.deposit_value ?? 0)
  const [cleanType, setCleanType] = useState<'none' | 'regular' | 'deep' | 'airbnb' | 'end_of_lease'>(
    (existingQuote?.clean_type as 'regular' | 'deep' | 'airbnb' | 'end_of_lease') ?? (initialCleanType as 'regular' | 'deep' | 'airbnb' | 'end_of_lease') ?? 'none',
  )
  const [cleanFrequency, setCleanFrequency] = useState<'oneoff' | 'weekly' | 'fortnightly' | 'monthly'>(
    (existingQuote?.clean_frequency as 'oneoff' | 'weekly' | 'fortnightly' | 'monthly') ?? (initialCleanFrequency as 'oneoff' | 'weekly' | 'fortnightly' | 'monthly') ?? 'oneoff',
  )
  const [showBookNow, setShowBookNow] = useState(false)
  const [bookDate, setBookDate] = useState('')
  const [bookTime, setBookTime] = useState('09:00')
  const [bookDuration, setBookDuration] = useState(120)
  const [internalPhotos, setInternalPhotos] = useState<{ path: string; name: string; uploaded_at: string }[]>(existingQuote?.internal_photos ?? [])

  const { subtotal, tax, total } = computeTotals(lineItems)   // gross, before discount
  const discountAmount = discountType === 'none' ? 0
    : discountType === 'percentage' ? roundMoney(subtotal * discountValue / 100)
    : Math.min(roundMoney(discountValue), subtotal)
  const netTotal = roundMoney(total - discountAmount)
  const depositAmount = calcDeposit(depositType, depositValue, netTotal)

  function addCatalogueItem(item: CatalogueItem) {
    setLineItems(prev => [...prev, { service_id: item.id, description: item.name, quantity: 1, unit_price: item.unit_price, tax_rate: item.tax_rate ?? 0, subtotal: item.unit_price }])
    setServiceSearch('')
  }

  function addBlankLine() { setLineItems(prev => [...prev, { description: '', quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 }]) }

  // From the room picker: one combined line item, description only — price stays manual.
  function addRoomsLine(description: string) {
    setLineItems(prev => [...prev, { description, quantity: 1, unit_price: 0, tax_rate: 0, subtotal: 0 }])
  }

  function updateLine(index: number, field: keyof LineItem, value: string | number) {
    setLineItems(prev => prev.map((item, i) => {
      if (i !== index) return item
      const updated = { ...item, [field]: value }
      if (field === 'quantity' || field === 'unit_price') updated.subtotal = lineSubtotal(Number(updated.quantity), Number(updated.unit_price))
      return updated
    }))
  }

  function removeLine(index: number) { setLineItems(prev => prev.filter((_, i) => i !== index)) }

  // AI "Polish": rewrite line descriptions into professional, customer-facing
  // wording. Accuracy is enforced server-side (prices/quantities never change).
  async function polishDescriptions(indexes: number[], which: number | 'all') {
    const valid = indexes.filter(i => lineItems[i]?.description?.trim())
    if (valid.length === 0) { toast.error('Add a description to polish first'); return }
    setPolishingIdx(which)
    try {
      const res = await fetch('/api/ai/polish-description', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ descriptions: valid.map(i => lineItems[i].description) }),
      })
      const data = await res.json()
      if (!res.ok || !Array.isArray(data.polished)) { toast.error(data.error ?? 'Could not polish wording'); return }
      setLineItems(prev => prev.map((item, i) => {
        const pos = valid.indexOf(i)
        return pos >= 0 && data.polished[pos] ? { ...item, description: String(data.polished[pos]) } : item
      }))
      toast.success(valid.length > 1 ? 'Descriptions polished' : 'Description polished')
    } catch {
      toast.error('Could not polish wording')
    } finally {
      setPolishingIdx(null)
    }
  }
  const polishLine = (i: number) => polishDescriptions([i], i)
  const polishAll = () => polishDescriptions(lineItems.map((_, i) => i), 'all')

  async function saveQuote(action: 'draft' | 'sent' | 'review') {
    if (!contactId) { toast.error('Please select a client'); return }
    if (lineItems.length === 0) { toast.error('Add at least one line item'); return }

    // Sending emails the quote — the client must have an email address.
    if (action === 'sent' || action === 'review') {
      const c = contacts.find(x => x.id === contactId)
      if (!c?.email) { toast.error('This client has no email address — add one, or save as draft'); return }
    }

    setSaving(true)
    const validUntil = new Date()
    validUntil.setDate(validUntil.getDate() + validDays)

    // Resolve the service address. An empty one-off (no street) falls back to
    // the client's default address. When "save to client" is ticked, create a
    // saved property first and link it.
    let propertyId = addressSel.property_id
    const serviceAddress: ServiceAddress | null =
      addressSel.service_address && addressSel.service_address.line1.trim() ? addressSel.service_address : null
    if (serviceAddress && addressSel.save_new && !propertyId) {
      const { data: newProp, error: propErr } = await supabase.from('properties').insert({
        org_id: orgId, contact_id: contactId,
        label: serviceAddress.label || 'Other', address_line1: serviceAddress.line1,
        address_line2: serviceAddress.line2 || null, suburb: serviceAddress.suburb,
        state: serviceAddress.state, postcode: serviceAddress.postcode,
      }).select('id').single()
      if (propErr) { toast.error(`Couldn't save the address: ${propErr.message}`); setSaving(false); return }
      propertyId = newProp?.id ?? null
    }

    // Update the existing row if we have one — either the quote this builder was
    // opened on, or a draft we already created earlier in this session. Only
    // INSERT when neither exists, so re-saving a new quote (e.g. after cancelling
    // Review & send) never spawns a duplicate draft.
    let quoteId = existingQuote?.id ?? createdQuoteId ?? undefined

    // Discount rides along as a flagged negative line so the DB total trigger
    // nets it; the % value is stored on the line so it reloads correctly.
    const savedLineItems = discountAmount > 0
      ? [...lineItems, {
          description: discountType === 'percentage' ? `Discount (${discountValue}%)` : 'Discount',
          quantity: 1, unit_price: -discountAmount, tax_rate: 0, subtotal: -discountAmount,
          is_discount: true, discount_type: discountType, discount_value: discountValue,
        }]
      : lineItems

    // quote_number stays blank ONLY on the first insert, so the DB trigger
    // assigns it. On any update we must NOT send it, or we'd wipe the number
    // the trigger already set (the trigger only fires on insert).
    const payload = { org_id: orgId, contact_id: contactId, ...(!quoteId && { quote_number: '' }), status: 'draft', line_items: savedLineItems, subtotal, tax, total: netTotal, notes_client: notes || null, notes_internal: internalNotes || null, valid_until: melbourneDateOnly(validUntil), sent_at: null, deposit_type: depositType, deposit_value: depositValue, deposit_amount: depositAmount, clean_type: cleanType === 'none' ? null : cleanType, clean_frequency: cleanFrequency, property_id: propertyId, service_address: serviceAddress }

    if (quoteId) {
      const { error } = await supabase.from('quotes').update(payload).eq('id', quoteId)
      if (error) { toast.error(error.message); setSaving(false); return }
    } else {
      const { data, error } = await supabase.from('quotes').insert(payload).select('id').single()
      if (error || !data) { toast.error(error?.message ?? 'Failed to save'); setSaving(false); return }
      quoteId = data.id
      setCreatedQuoteId(data.id)
    }

    if (action === 'draft') {
      toast.success('Quote saved as draft')
      setSaving(false)
      router.push(`/quotes/${quoteId}`)
      return
    }

    if (action === 'review') {
      // Draft is saved; load the default email and open the editor before sending.
      const res = await fetch(`/api/quotes/${quoteId}/send`)
      const draft = await res.json().catch(() => null)
      setSaving(false)
      if (!res.ok) { toast.error(draft?.error ?? 'Saved as draft — could not load the email'); router.push(`/quotes/${quoteId}`); return }
      setReviewQuoteId(quoteId!)
      setEmailDraft(draft)
      return
    }

    // action === 'sent' — actually email the quote (PDF attached) via the send route
    const res = await fetch(`/api/quotes/${quoteId}/send`, { method: 'POST' })
    const data = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) {
      toast.error(data?.error ? `Saved as draft — sending failed: ${data.error}` : 'Saved as draft, but sending failed')
    } else {
      toast.success('Quote sent')
    }
    router.push(`/quotes/${quoteId}`)
  }

  // Send the reviewed/edited email for the already-saved draft.
  async function sendReviewedQuote(subject: string, message: string, cc: string) {
    if (!reviewQuoteId) return
    setSaving(true)
    const res = await fetch(`/api/quotes/${reviewQuoteId}/send`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, message, cc }),
    })
    const data = await res.json().catch(() => null)
    setSaving(false)
    if (!res.ok) toast.error(data?.error ? `Saved as draft — sending failed: ${data.error}` : 'Saved as draft, but sending failed')
    else toast.success('Quote sent')
    setEmailDraft(null)
    router.push(`/quotes/${reviewQuoteId}`)
  }

  async function acceptAndBook() {
    if (!contactId) { toast.error('Please select a client'); return }
    if (lineItems.length === 0) { toast.error('Add at least one line item'); return }
    if (!bookDate) { toast.error('Pick a date for the job'); return }

    setSaving(true)
    const validUntil = new Date()
    validUntil.setDate(validUntil.getDate() + validDays)

    let propertyId = addressSel.property_id
    const serviceAddress: ServiceAddress | null =
      addressSel.service_address && addressSel.service_address.line1.trim() ? addressSel.service_address : null
    if (serviceAddress && addressSel.save_new && !propertyId) {
      const { data: newProp, error: propErr } = await supabase.from('properties').insert({
        org_id: orgId, contact_id: contactId,
        label: serviceAddress.label || 'Other', address_line1: serviceAddress.line1,
        address_line2: serviceAddress.line2 || null, suburb: serviceAddress.suburb,
        state: serviceAddress.state, postcode: serviceAddress.postcode,
      }).select('id').single()
      if (propErr) { toast.error(`Couldn't save the address: ${propErr.message}`); setSaving(false); return }
      propertyId = newProp?.id ?? null
    }

    let quoteId = existingQuote?.id ?? createdQuoteId ?? undefined
    const savedLineItems = discountAmount > 0
      ? [...lineItems, {
          description: discountType === 'percentage' ? `Discount (${discountValue}%)` : 'Discount',
          quantity: 1, unit_price: -discountAmount, tax_rate: 0, subtotal: -discountAmount,
          is_discount: true, discount_type: discountType, discount_value: discountValue,
        }]
      : lineItems

    const now = new Date().toISOString()
    const payload = {
      org_id: orgId, contact_id: contactId, ...(!quoteId && { quote_number: '' }),
      status: 'approved', approved_at: now, approved_by: 'Accepted on the spot',
      line_items: savedLineItems, subtotal, tax, total: netTotal,
      notes_client: notes || null, notes_internal: internalNotes || null,
      valid_until: melbourneDateOnly(validUntil), sent_at: null,
      deposit_type: depositType, deposit_value: depositValue, deposit_amount: depositAmount,
      clean_type: cleanType === 'none' ? null : cleanType, clean_frequency: cleanFrequency,
      property_id: propertyId, service_address: serviceAddress,
    }

    if (quoteId) {
      const { error } = await supabase.from('quotes').update(payload).eq('id', quoteId)
      if (error) { toast.error(error.message); setSaving(false); return }
    } else {
      const { data, error } = await supabase.from('quotes').insert(payload).select('id, quote_number').single()
      if (error || !data) { toast.error(error?.message ?? 'Failed to save'); setSaving(false); return }
      quoteId = data.id
    }

    const { data: savedQuote } = await supabase.from('quotes').select('quote_number').eq('id', quoteId).single()
    const quoteNumber = savedQuote?.quote_number ?? 'quote'

    const startISO = melbourneToUtcISO(bookDate, bookTime || '09:00')
    const endISO = new Date(new Date(startISO).getTime() + (bookDuration || 120) * 60000).toISOString()

    const { data: job, error: jobErr } = await supabase.from('jobs').insert({
      org_id: orgId, contact_id: contactId, property_id: propertyId,
      title: `Job from ${quoteNumber}`,
      status: 'scheduled', quote_id: quoteId,
      clean_type: cleanType === 'none' ? null : cleanType,
      scheduled_start: startISO, scheduled_end: endISO,
    }).select('id').single()

    if (jobErr || !job) { toast.error('Quote saved & approved but failed to create job'); setSaving(false); router.push(`/quotes/${quoteId}`); return }

    if (depositType !== 'none' && depositAmount > 0) {
      await supabase.from('invoices').insert({
        org_id: orgId, contact_id: contactId, job_id: job.id, quote_id: quoteId,
        invoice_type: 'deposit', status: 'sent',
        line_items: [{ description: `Deposit for ${quoteNumber}`, quantity: 1, unit_price: depositAmount, tax_rate: 0, subtotal: depositAmount }],
        due_date: melbourneDateOnly(new Date(Date.now() + 7 * 86400000)),
      })
    }

    await supabase.from('quotes').update({ status: 'converted' }).eq('id', quoteId)

    // Send the quote email to the client so they have a copy
    fetch(`/api/quotes/${quoteId}/send`, { method: 'POST' }).catch(() => {})

    setSaving(false)
    toast.success(`Job scheduled for ${formatDate(startISO)}${depositAmount > 0 ? ' — deposit invoice created' : ''} — quote emailed`)
    router.push(`/jobs/${job.id}`)
  }

  const catalogueItems: CatalogueItem[] = [...services.map(s => ({ ...s, type: 'service' as const })), ...products.filter(p => !services.some(s => s.name === p.name))]
  const filteredServices = catalogueItems.filter(s => s.name.toLowerCase().includes(serviceSearch.toLowerCase()) || (s.category ?? '').toLowerCase().includes(serviceSearch.toLowerCase()))

  return (
    <div style={{ maxWidth: 960 }}>
      {/* Back nav */}
      <div style={{ marginBottom: 20 }}>
        {onCancel ? (
          <button onClick={onCancel} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.muted, fontSize: 12, background: 'none', border: 'none', cursor: 'pointer' }} className="hover:opacity-70 transition-opacity">
            <ChevronLeft style={{ width: 14, height: 14 }} />Cancel editing
          </button>
        ) : (
          <Link href="/quotes" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: C.muted, fontSize: 12, textDecoration: 'none' }} className="hover:opacity-70 transition-opacity">
            <ChevronLeft style={{ width: 14, height: 14 }} />Back to quotes
          </Link>
        )}
      </div>

      {/* Header */}
      <div style={{ marginBottom: 24, gap: 16 }} className="flex flex-col sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 style={{ fontFamily: C.serif, color: C.navy, fontSize: 28, fontWeight: 300, marginBottom: 2 }}>{mode === 'new' ? 'New Quote' : 'Edit Quote'}</h1>
          <p style={{ color: C.muted, fontSize: 12 }}>{existingQuote?.quote_number ?? (mode === 'new' ? 'Number assigned on save' : '')}</p>
        </div>
        <div style={{ gap: 8 }} className="flex flex-wrap sm:flex-nowrap sm:shrink-0">
          <button onClick={() => saveQuote('draft')} disabled={saving}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid ${C.border}`, color: C.muted, background: '#fff', cursor: 'pointer' }}
            className="uppercase hover:opacity-70 transition-opacity">
            <Save style={{ width: 12, height: 12 }} />Save draft
          </button>
          <button onClick={() => saveQuote('review')} disabled={saving}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid ${C.border}`, color: '#4A5A65', background: '#fff', cursor: 'pointer' }}
            className="uppercase hover:opacity-70 transition-opacity">
            <Pencil style={{ width: 12, height: 12 }} />Review & send
          </button>
          <button onClick={() => saveQuote('sent')} disabled={saving}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer' }}
            className="uppercase hover:opacity-90 transition-opacity">
            <Send style={{ width: 12, height: 12 }} />Save & send
          </button>
        </div>
      </div>

      <div style={{ gap: 20, alignItems: 'start' }} className="grid grid-cols-1 lg:grid-cols-[1fr_280px]">
        {/* Main column */}
        <div className="space-y-5">
          {/* Client */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }} className="space-y-4">
            <div>
              <p style={{ color: C.navy, fontSize: 12, fontWeight: 500, marginBottom: 12 }}>Client</p>
              <label style={labelSt}>Select client</label>
              <ContactPicker contacts={contacts} value={contactId} onChange={changeContact} />
            </div>
            {contactId && (
              <div>
                <label style={labelSt}>Service address</label>
                <AddressPicker contactId={contactId} value={addressSel} onChange={setAddressSel} />
              </div>
            )}
          </div>

          {/* Line items */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }} className="space-y-4">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Line Items</p>
              <AiQuoteAssist services={services} onAdd={items => setLineItems(prev => [...prev, ...items])} />
            </div>

            {/* Service search */}
            <div style={{ position: 'relative' }}>
              <input placeholder="Search services to add…" value={serviceSearch} onChange={e => setServiceSearch(e.target.value)} style={inp} />
              {serviceSearch && filteredServices.length > 0 && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 10, marginTop: 2, backgroundColor: '#fff', border: `1px solid ${C.border}`, boxShadow: '0 4px 20px rgba(44,62,80,0.12)', maxHeight: 256, overflowY: 'auto' }}>
                  {filteredServices.map(item => (
                    <button key={item.id} onClick={() => addCatalogueItem(item)}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'none', border: 'none', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', textAlign: 'left' }}
                      className="hover:bg-stone-50 transition-colors">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <p style={{ color: C.navy, fontSize: 13 }} className="truncate">{item.name}</p>
                          {item.type === 'product' && (
                            <span style={{ fontSize: 9, padding: '2px 6px', letterSpacing: '0.1em', textTransform: 'uppercase', backgroundColor: 'rgba(245,158,11,0.1)', color: '#b45309', flexShrink: 0 }}>Material</span>
                          )}
                        </div>
                        {item.description && <p style={{ color: C.muted, fontSize: 11 }} className="truncate">{item.description}</p>}
                      </div>
                      <span style={{ color: C.navy, fontSize: 13, fontWeight: 500, flexShrink: 0, marginLeft: 12 }}>{formatCurrencyExact(item.unit_price)} / {item.unit}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Items table */}
            {lineItems.length > 0 && (
              <div className="space-y-1.5">
                {lineItems.map((item, i) => (
                  <div key={i} style={{ padding: '8px 8px', backgroundColor: '#fff', border: `1px solid ${C.border}` }}>
                    {/* Qty / Price / Total + delete */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <span style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Qty</span>
                        <input type="number" value={item.quantity} onChange={e => updateLine(i, 'quantity', parseFloat(e.target.value) || 0)} min="0"
                          style={{ ...inp, width: 48, padding: '3px 6px', fontSize: 12, textAlign: 'right' }} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                        <span style={{ color: C.muted, fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Price</span>
                        <input type="number" value={item.unit_price} onChange={e => updateLine(i, 'unit_price', parseFloat(e.target.value) || 0)} min="0"
                          style={{ ...inp, width: 72, padding: '3px 6px', fontSize: 12, textAlign: 'right' }} />
                      </div>
                      <span style={{ marginLeft: 'auto', color: C.navy, fontSize: 12, fontWeight: 500 }}>{formatCurrencyExact(item.subtotal)}</span>
                      <button type="button" onClick={() => { const show = `note-${i}`; setShowNote(prev => prev === show ? null : show) }}
                        title={item.internal_note ? 'Edit internal note' : 'Add internal note'}
                        style={{ flexShrink: 0, color: item.internal_note ? '#b45309' : C.muted, background: 'none', border: 'none', cursor: 'pointer', padding: 2, opacity: 0.7 }}
                        className="hover:opacity-100 transition-opacity">
                        <StickyNote style={{ width: 12, height: 12 }} />
                      </button>
                      <button onClick={() => removeLine(i)} style={{ flexShrink: 0, color: C.muted, background: 'none', border: 'none', cursor: 'pointer', padding: 2 }} className="hover:opacity-70 transition-opacity">
                        <Trash2 style={{ width: 12, height: 12 }} />
                      </button>
                    </div>
                    {/* Description + polish button */}
                    <div style={{ position: 'relative', marginTop: 6 }}>
                      <textarea value={item.description} onChange={e => updateLine(i, 'description', e.target.value)} placeholder="Item description" rows={2}
                        style={{ ...inp, padding: '5px 30px 5px 8px', fontSize: 12, lineHeight: 1.4, minHeight: 34, resize: 'vertical' }} />
                      <button type="button" onClick={() => polishLine(i)} disabled={polishingIdx !== null || !item.description.trim()} title="Polish wording with AI"
                        style={{ position: 'absolute', top: 6, right: 6, color: C.sage, background: 'none', border: 'none', cursor: polishingIdx !== null || !item.description.trim() ? 'default' : 'pointer', padding: 2, opacity: polishingIdx !== null || !item.description.trim() ? 0.3 : 0.7 }}
                        className="hover:opacity-100 transition-opacity">
                        <Sparkles style={{ width: 13, height: 13, animation: polishingIdx === i ? 'pulse 1s ease-in-out infinite' : undefined }} />
                      </button>
                    </div>
                    {/* Internal note — toggled */}
                    {(showNote === `note-${i}` || item.internal_note) && (
                      <input value={item.internal_note ?? ''} onChange={e => updateLine(i, 'internal_note', e.target.value)}
                        placeholder="Internal note — hidden from client (e.g. 25 panes)"
                        style={{ ...inp, marginTop: 4, padding: '4px 8px', fontSize: 11, color: C.muted, backgroundColor: '#FAFAF8' }} />
                    )}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <button onClick={() => setShowRoomPicker(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.sage, fontSize: 12, background: 'none', border: 'none', cursor: 'pointer' }}
                className="hover:opacity-70 transition-opacity">
                <DoorOpen style={{ width: 13, height: 13 }} />Add rooms
              </button>
              <span style={{ color: C.border, fontSize: 12 }}>·</span>
              <button onClick={addBlankLine}
                style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.sage, fontSize: 12, background: 'none', border: 'none', cursor: 'pointer' }}
                className="hover:opacity-70 transition-opacity">
                <Plus style={{ width: 13, height: 13 }} />Add custom line item
              </button>
              {lineItems.length > 0 && (
                <>
                  <span style={{ color: C.border, fontSize: 12 }}>·</span>
                  <button onClick={polishAll} disabled={polishingIdx !== null}
                    title="Rewrite every line description into polished, professional wording"
                    style={{ display: 'flex', alignItems: 'center', gap: 6, color: C.sage, fontSize: 12, background: 'none', border: 'none', cursor: polishingIdx !== null ? 'default' : 'pointer', opacity: polishingIdx !== null ? 0.5 : 1 }}
                    className="hover:opacity-70 transition-opacity">
                    <Sparkles style={{ width: 13, height: 13 }} />{polishingIdx === 'all' ? 'Polishing…' : 'Polish all descriptions'}
                  </button>
                </>
              )}
            </div>

            {lineItems.length > 0 && (
              <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }} className="space-y-2">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>Subtotal</span><span>{formatCurrencyExact(subtotal)}</span></div>
                {tax > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>GST (10%)</span><span>{formatCurrencyExact(tax)}</span></div>}

                {/* Discount */}
                {discountType === 'none' ? (
                  <button type="button" onClick={() => { setDiscountType('fixed'); setDiscountValue(0) }}
                    style={{ color: C.sage, fontSize: 12, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                    className="hover:opacity-70 transition-opacity">+ Add discount</button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: '#b45309', fontSize: 12 }}>Discount</span>
                      <div style={{ display: 'flex', border: `1px solid ${C.border}` }}>
                        {(['fixed', 'percentage'] as const).map(t => (
                          <button key={t} type="button" onClick={() => setDiscountType(t)}
                            style={{ padding: '3px 8px', fontSize: 12, border: 'none', cursor: 'pointer', background: discountType === t ? C.sage : '#fff', color: discountType === t ? '#fff' : C.muted }}>
                            {t === 'fixed' ? '$' : '%'}
                          </button>
                        ))}
                      </div>
                      <input type="number" min={0} value={discountValue || ''} onChange={e => setDiscountValue(Math.max(0, parseFloat(e.target.value) || 0))}
                        style={{ ...inp, width: 64, padding: '3px 6px', fontSize: 12, textAlign: 'right' }} />
                      <button type="button" onClick={() => { setDiscountType('none'); setDiscountValue(0) }} title="Remove discount"
                        style={{ color: C.muted, background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, lineHeight: 1 }}>×</button>
                    </div>
                    <span style={{ color: '#b45309', fontSize: 12, fontWeight: 500 }}>−{formatCurrencyExact(discountAmount)}</span>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 10, marginTop: 4 }}>
                  <span style={{ color: C.navy, fontSize: 14, fontWeight: 600 }}>Total</span>
                  <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 18 }}>{formatCurrencyExact(netTotal)}</span>
                </div>
                {depositType !== 'none' && depositAmount > 0 && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 8, fontSize: 12, color: '#b45309', fontWeight: 500 }}>
                      <span>Deposit required{depositType === 'percentage' && <span style={{ color: C.muted, fontWeight: 400 }}> ({depositValue}%)</span>}</span>
                      <span>{formatCurrencyExact(depositAmount)}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.muted }}>
                      <span>Balance on completion</span><span>{formatCurrencyExact(netTotal - depositAmount)}</span>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Notes */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 20 }} className="space-y-4">
            <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Notes</p>
            <div>
              <label style={labelSt}>Client-visible notes</label>
              <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Payment terms, what's included, special instructions…" rows={3} style={{ ...inp, resize: 'none' }} />
            </div>
            <div>
              <label style={labelSt}>Internal notes (not shown to client)</label>
              <textarea value={internalNotes} onChange={e => setInternalNotes(e.target.value)} placeholder="Internal notes for your team…" rows={2} style={{ ...inp, resize: 'none' }} />
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {initialSource !== 'exterior' && (
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }} className="space-y-3">
            <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Quote Settings</p>
            <div>
              <label style={labelSt}>Valid for (days)</label>
              <input type="number" value={validDays} onChange={e => setValidDays(parseInt(e.target.value) || 14)} min="1" max="365" style={{ ...inp }} />
            </div>
            <div>
              <label style={labelSt}>Scope of work (clean type)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                {([
                  ['none', 'None'],
                  ['regular', 'Regular'],
                  ['deep', 'Deep'],
                  ['airbnb', 'Airbnb'],
                  ['end_of_lease', 'End of Lease'],
                ] as const).map(([val, label]) => (
                  <button key={val} type="button" onClick={() => setCleanType(val)}
                    style={{
                      padding: '7px 0', fontSize: 11, letterSpacing: '0.04em', cursor: 'pointer',
                      border: `1px solid ${cleanType === val ? C.sage : C.border}`,
                      backgroundColor: cleanType === val ? C.sage : '#fff',
                      color: cleanType === val ? '#fff' : C.muted,
                    }}>
                    {label}
                  </button>
                ))}
              </div>
              <p style={{ color: C.muted, fontSize: 10, marginTop: 6, lineHeight: 1.4 }}>
                Adds a matching Scope of Work page to the quote. &quot;None&quot; = no scope shown.
              </p>
            </div>
            <div>
              <label style={labelSt}>Clean frequency</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {([
                  ['oneoff', 'One-off'],
                  ['weekly', 'Weekly'],
                  ['fortnightly', 'Fortnightly'],
                  ['monthly', 'Monthly'],
                ] as const).map(([val, label]) => (
                  <button key={val} type="button" onClick={() => setCleanFrequency(val)}
                    style={{
                      padding: '7px 0', fontSize: 11, letterSpacing: '0.04em', cursor: 'pointer',
                      border: `1px solid ${cleanFrequency === val ? C.sage : C.border}`,
                      backgroundColor: cleanFrequency === val ? C.sage : '#fff',
                      color: cleanFrequency === val ? '#fff' : C.muted,
                    }}>
                    {label}
                  </button>
                ))}
              </div>
              <p style={{ color: C.muted, fontSize: 10, marginTop: 6, lineHeight: 1.4 }}>
                How often the clean recurs. Shown on the quote when it&apos;s not one-off.
              </p>
            </div>
          </div>
          )}

          {/* Deposit */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }} className="space-y-3">
            <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Deposit</p>
            <div style={{ display: 'flex', border: `1px solid ${C.border}` }}>
              {(['none', 'percentage', 'fixed'] as const).map(t => (
                <button key={t} onClick={() => { setDepositType(t); setDepositValue(t === 'percentage' ? 30 : 0) }}
                  style={{ flex: 1, padding: '6px 0', fontSize: 11, letterSpacing: '0.06em', border: 'none', backgroundColor: depositType === t ? C.navy : '#fff', color: depositType === t ? '#fff' : C.muted, cursor: 'pointer' }}
                  className="uppercase">
                  {t === 'none' ? 'None' : t === 'percentage' ? '%' : '$'}
                </button>
              ))}
            </div>
            {depositType !== 'none' && (
              <div>
                <label style={labelSt}>{depositType === 'percentage' ? 'Percentage (%)' : 'Fixed amount ($)'}</label>
                <input type="number" value={depositValue} onChange={e => setDepositValue(parseFloat(e.target.value) || 0)} min="0" max={depositType === 'percentage' ? 100 : undefined} style={inp} />
                {depositAmount > 0 && <p style={{ color: C.sage, fontSize: 11, marginTop: 4 }}>Deposit due: {formatCurrencyExact(depositAmount)}</p>}
              </div>
            )}
          </div>

          {/* Business info */}
          {org && (
            <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }} className="space-y-2">
              <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>From</p>
              <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{org.name}</p>
              {org.abn && <p style={{ color: C.muted, fontSize: 11 }}>ABN: {org.abn}</p>}
              {org.email && <p style={{ color: C.muted, fontSize: 11 }}>{org.email}</p>}
              {org.phone && <p style={{ color: C.muted, fontSize: 11 }}>{org.phone}</p>}
            </div>
          )}

          {/* Internal photos — available once the quote has been saved */}
          {(existingQuote?.id || createdQuoteId) && (
            <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }}>
              <QuotePhotos
                quoteId={(existingQuote?.id ?? createdQuoteId)!}
                photos={internalPhotos}
                onChange={setInternalPhotos}
              />
            </div>
          )}

          {/* Summary + actions */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }} className="space-y-3">
            <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Summary</p>
            <div className="space-y-2">
              {[['Items', lineItems.length.toString()], ['Subtotal', formatCurrencyExact(subtotal)], ['GST', formatCurrencyExact(tax)]].map(([l, v]) => (
                <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>{l}</span><span>{v}</span></div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 8, marginTop: 4 }}>
                <span style={{ color: C.navy, fontSize: 13, fontWeight: 600 }}>Total</span>
                <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 16 }}>{formatCurrencyExact(total)}</span>
              </div>
              {depositType !== 'none' && depositAmount > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 8, fontSize: 12, color: '#b45309', fontWeight: 500 }}>
                    <span>Deposit{depositType === 'percentage' && ` (${depositValue}%)`}</span>
                    <span>{formatCurrencyExact(depositAmount)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.muted }}>
                    <span>Balance due</span><span>{formatCurrencyExact(total - depositAmount)}</span>
                  </div>
                </>
              )}
            </div>
            <div className="space-y-2" style={{ paddingTop: 8 }}>
              <button onClick={() => saveQuote('sent')} disabled={saving}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer' }}
                className="uppercase hover:opacity-90 transition-opacity">
                <Send style={{ width: 12, height: 12 }} />Send quote
              </button>
              <button onClick={() => saveQuote('review')} disabled={saving}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid ${C.border}`, color: '#4A5A65', background: '#fff', cursor: 'pointer' }}
                className="uppercase hover:opacity-70 transition-opacity">
                <Pencil style={{ width: 12, height: 12 }} />Review & send
              </button>
              <button onClick={() => saveQuote('draft')} disabled={saving}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid ${C.border}`, color: C.muted, background: '#fff', cursor: 'pointer' }}
                className="uppercase hover:opacity-70 transition-opacity">
                <Save style={{ width: 12, height: 12 }} />Save draft
              </button>
            </div>
          </div>

          {/* Accept & book on the spot */}
          <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: 16 }} className="space-y-3">
            <button type="button" onClick={() => setShowBookNow(v => !v)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarCheck style={{ width: 13, height: 13, color: C.sage }} />
                <p style={{ color: C.navy, fontSize: 12, fontWeight: 500 }}>Accept & book now</p>
              </div>
              <ChevronDown style={{ width: 13, height: 13, color: C.muted, transform: showBookNow ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s' }} />
            </button>
            {showBookNow && (
              <div className="space-y-3" style={{ paddingTop: 4 }}>
                <p style={{ color: C.muted, fontSize: 11, lineHeight: 1.4 }}>
                  Customer said yes on the spot? Save, approve, and create a scheduled job in one go.
                </p>
                <div>
                  <label style={labelSt}>Date *</label>
                  <input type="date" value={bookDate} min={melbourneDateOnly()} onChange={e => setBookDate(e.target.value)}
                    style={{ ...inp }} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={labelSt}>Start time</label>
                    <input type="time" value={bookTime} onChange={e => setBookTime(e.target.value)} style={{ ...inp }} />
                  </div>
                  <div>
                    <label style={labelSt}>Duration (min)</label>
                    <input type="number" min={15} step={15} value={bookDuration}
                      onChange={e => setBookDuration(Number(e.target.value) || 120)} style={{ ...inp }} />
                  </div>
                </div>
                <button onClick={acceptAndBook} disabled={saving || !bookDate}
                  style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '9px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.sage, color: '#fff', border: 'none', cursor: saving || !bookDate ? 'default' : 'pointer', opacity: saving || !bookDate ? 0.5 : 1 }}
                  className="uppercase hover:opacity-90 transition-opacity">
                  <CalendarCheck style={{ width: 12, height: 12 }} />{saving ? 'Booking…' : 'Accept & book job'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {emailDraft && reviewQuoteId && (
        <SendEmailModal
          draft={emailDraft}
          sending={saving}
          onSend={sendReviewedQuote}
          onClose={() => setEmailDraft(null)}
          previewUrl={`/api/quotes/${reviewQuoteId}/preview`}
          pdfUrl={`/api/quotes/${reviewQuoteId}/pdf`}
          documentLabel="quote"
        />
      )}

      <RoomPickerModal open={showRoomPicker} onClose={() => setShowRoomPicker(false)} onAdd={addRoomsLine} />
    </div>
  )
}
