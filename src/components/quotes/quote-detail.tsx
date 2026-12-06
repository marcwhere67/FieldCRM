'use client'

import { useState, useTransition } from 'react'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { QuoteBuilder } from '@/components/quotes/quote-builder'
import { formatCurrencyExact, formatDate, melbourneDateOnly } from '@/lib/format'
import { melbourneToUtcISO } from '@/lib/recurring'
import { resolveServiceAddress, type ServiceAddress } from '@/lib/address'
import { toast } from 'sonner'
import { ArrowLeft, Send, CheckCircle, XCircle, Copy, Trash2, Edit2, ExternalLink, MoreHorizontal, Pencil, ChevronDown, Clock } from 'lucide-react'
import { QUOTE_TERMS, getScope, ADD_ONS } from '@/lib/scope-of-work'
import { SendEmailModal, type EmailDraft } from '@/components/emails/send-email-modal'
import { ShareDocButton } from '@/components/ui/share-doc-button'
import { QuotePhotos } from './quote-photos'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#74808B', subtle: 'rgba(44,62,80,0.08)',
  border: 'rgba(44,62,80,0.09)', serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

const FREQ_LABELS: Record<string, string> = { oneoff: 'One-off', weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' }

const schedInput: React.CSSProperties = { backgroundColor: '#fff', border: '1px solid rgba(118,165,143,0.35)', color: C.fg, fontSize: 13, height: 34, padding: '0 10px', outline: 'none', boxSizing: 'border-box' }
const schedLabel: React.CSSProperties = { color: '#3f6b57', fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 5, display: 'block' }

const STATUS_STYLE: Record<string, { bg: string; color: string; border: string }> = {
  draft:     { bg: 'rgba(44,62,80,0.06)',    color: '#4A5A65', border: 'rgba(44,62,80,0.15)' },
  sent:      { bg: 'rgba(37,99,235,0.07)',   color: '#2563eb', border: 'rgba(37,99,235,0.18)' },
  viewed:    { bg: 'rgba(124,58,237,0.07)',  color: '#7c3aed', border: 'rgba(124,58,237,0.18)' },
  approved:  { bg: 'rgba(118,165,143,0.10)', color: '#5d8c76', border: 'rgba(118,165,143,0.28)' },
  declined:  { bg: 'rgba(220,38,38,0.07)',   color: '#dc2626', border: 'rgba(220,38,38,0.18)' },
  expired:   { bg: 'rgba(44,62,80,0.06)',    color: '#74808B', border: 'rgba(44,62,80,0.15)' },
  converted: { bg: 'rgba(118,165,143,0.10)', color: '#5d8c76', border: 'rgba(118,165,143,0.28)' },
}

interface LineItem { id: string; description: string; quantity: number; unit_price: number; subtotal: number; tax_rate: number }
interface Contact { id: string; first_name: string; last_name: string; email: string | null; phone: string | null }
interface Property { id: string; label: string | null; address_line1: string | null; suburb: string | null; state: string | null; postcode: string | null }
interface Quote {
  id: string; quote_number: string; status: string; subtotal: number; tax: number; total: number
  valid_until: string | null; sent_at: string | null; approved_at: string | null; declined_at: string | null
  notes_client: string | null; notes_internal: string | null; line_items: LineItem[]
  deposit_type: string; deposit_value: number; deposit_amount: number; created_at: string
  clean_type: string | null
  clean_frequency: string | null
  property_id: string | null
  service_address: ServiceAddress | null
  internal_photos?: { path: string; name: string; uploaded_at: string }[]
  contacts: Contact[] | Contact | null; properties: Property[] | Property | null
}
interface Service { id: string; name: string; description: string | null; unit_price: number; unit: string; tax_rate: number }
interface CatalogueItem { id: string; name: string; description: string | null; unit_price: number; unit: string; type?: 'service' | 'product'; category?: string | null }
interface Props {
  quote: Quote; services: Service[]; products?: CatalogueItem[]; contacts: Contact[]
  org: { name: string; abn: string | null; email: string | null; phone: string | null; address: string | null; logo_url: string | null; default_payment_terms_days: number | null } | null
  orgId: string
  viewCount?: number
  lastViewedAt?: string | null
}

export function QuoteDetail({ quote, services, products = [], contacts, org, orgId, viewCount = 0, lastViewedAt = null }: Props) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [isPending, startTransition] = useTransition()
  const supabase = createClient()

  const contact = Array.isArray(quote.contacts) ? quote.contacts[0] : quote.contacts
  const property = Array.isArray(quote.properties) ? quote.properties[0] : quote.properties
  // Prefer the per-quote address snapshot; fall back to the linked property.
  const serviceAddr = resolveServiceAddress(quote.service_address, property)
  const approvalUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/quote-approval/${quote.id}`
  const st = STATUS_STYLE[quote.status] ?? STATUS_STYLE.draft

  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null)
  const [loadingDraft, setLoadingDraft] = useState(false)
  const [internalPhotos, setInternalPhotos] = useState<{ path: string; name: string; uploaded_at: string }[]>(quote.internal_photos ?? [])
  const [schedDate, setSchedDate] = useState('')
  const [schedTime, setSchedTime] = useState('09:00')
  const [schedDuration, setSchedDuration] = useState(120)
  const [scopeOpen, setScopeOpen] = useState(true)
  const [termsOpen, setTermsOpen] = useState(false)
  const scope = getScope(quote.clean_type)

  function sendQuote(override?: { subject: string; message: string; cc?: string }) {
    if (!contact?.email) { toast.error('Contact has no email address'); return }
    startTransition(async () => {
      const res = await fetch(`/api/quotes/${quote.id}/send`, {
        method: 'POST',
        ...(override && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(override) }),
      })
      const data = await res.json()
      if (!res.ok) { toast.error(data.error ?? 'Failed to send quote'); return }
      toast.success(`Quote emailed to ${contact.email}`)
      setEmailDraft(null)
      router.refresh()
    })
  }

  // Fetch the default draft, then open the editor so it can be tweaked before sending.
  async function openReview() {
    if (!contact?.email) { toast.error('Contact has no email address'); return }
    setLoadingDraft(true)
    try {
      const res = await fetch(`/api/quotes/${quote.id}/send`)
      const data = await res.json()
      if (!res.ok) { toast.error(data.error ?? 'Could not load the email'); return }
      setEmailDraft(data)
    } finally {
      setLoadingDraft(false)
    }
  }

  async function deleteQuote() {
    if (!(await confirmDialog({ message: 'Delete this quote? This cannot be undone.', danger: true, confirmText: 'Delete' }))) return
    startTransition(async () => {
      const { error } = await supabase.from('quotes').delete().eq('id', quote.id)
      if (error) { toast.error('Failed to delete quote'); return }
      toast.success('Quote deleted'); router.push('/quotes')
    })
  }

  async function copyApprovalLink() { await navigator.clipboard.writeText(approvalUrl); toast.success('Approval link copied') }

  async function markApproved() {
    if (!(await confirmDialog({ message: 'Mark this quote as approved on the client\'s behalf? Do this only if the client has confirmed (e.g. by phone).' }))) return
    startTransition(async () => {
      const { error } = await supabase
        .from('quotes')
        .update({ status: 'approved', approved_at: new Date().toISOString() })
        .eq('id', quote.id)
      if (error) { toast.error('Failed to mark as approved'); return }
      toast.success('Quote marked as approved')
      router.refresh()
    })
  }

  async function markDeclined() {
    if (!(await confirmDialog({ message: 'Mark this quote as declined? Do this once the client has told you they won\'t be going ahead.' }))) return
    startTransition(async () => {
      const { error } = await supabase
        .from('quotes')
        .update({ status: 'declined', declined_at: new Date().toISOString() })
        .eq('id', quote.id)
      if (error) { toast.error('Failed to mark as declined'); return }
      toast.success('Quote marked as declined')
      router.refresh()
    })
  }

  async function convertToJob() {
    startTransition(async () => {
      // A date here is optional — without one the job lands in the Schedule
      // page's "needs scheduling" tray instead of on the calendar.
      const startISO = schedDate ? melbourneToUtcISO(schedDate, schedTime || '09:00') : null
      const endISO = startISO
        ? new Date(new Date(startISO).getTime() + (schedDuration || 120) * 60000).toISOString()
        : null

      const { data: job, error } = await supabase.from('jobs').insert({
        org_id: orgId, contact_id: contact?.id, property_id: property?.id,
        title: `Job from ${quote.quote_number}`,
        status: startISO ? 'scheduled' : 'draft',
        quote_id: quote.id,
        clean_type: quote.clean_type ?? null,
        scheduled_start: startISO, scheduled_end: endISO,
      }).select('id').single()
      if (error || !job) { toast.error('Failed to convert to job'); return }
      if (quote.deposit_type !== 'none' && quote.deposit_amount > 0) {
        const { data: depInv } = await supabase.from('invoices').insert({
          org_id: orgId, contact_id: contact?.id, job_id: job.id, quote_id: quote.id,
          invoice_type: 'deposit', status: 'draft',
          line_items: [{ description: `Deposit for ${quote.quote_number}`, quantity: 1, unit_price: quote.deposit_amount, tax_rate: 0, subtotal: quote.deposit_amount }],
          due_date: melbourneDateOnly(new Date(Date.now() + 7 * 86400000)),
        }).select('id').single()
        if (depInv) {
          await supabase.rpc('finalize_invoice_number', { p_invoice_id: depInv.id })
        }
      }
      await supabase.from('quotes').update({ status: 'converted' }).eq('id', quote.id)
      toast.success(
        startISO
          ? `Job scheduled for ${formatDate(startISO)}${quote.deposit_amount > 0 ? ' — deposit invoice created' : ''}`
          : quote.deposit_amount > 0 ? 'Converted to job — deposit invoice created' : 'Converted to job',
      )
      router.push(`/jobs/${job.id}`)
    })
  }

  if (editing) {
    return <QuoteBuilder quote={quote} contacts={contacts} services={services} products={products} org={org} orgId={orgId} mode="edit" onCancel={() => setEditing(false)} />
  }

  return (
    <div style={{ maxWidth: 896 }} className="space-y-5">
      {/* Back */}
      <Link href="/quotes" style={{ color: C.muted }} className="inline-flex items-center gap-1.5 text-xs hover:text-[#2C3E50] transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" />Back to quotes
      </Link>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 style={{ fontFamily: C.serif, color: C.navy, fontSize: 28, fontWeight: 300 }}>{quote.quote_number}</h1>
            <span style={{ backgroundColor: st.bg, color: st.color, border: `1px solid ${st.border}`, fontSize: 9, letterSpacing: '0.1em', padding: '3px 10px' }} className="uppercase">{quote.status}</span>
          </div>
          {contact && (
            <Link href={`/contacts/${contact.id}`} style={{ color: C.muted, fontSize: 13 }} className="hover:text-[#2C3E50] transition-colors">
              {contact.first_name} {contact.last_name}
            </Link>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {quote.status === 'draft' && contact && (
            <Link href={`/contacts/${contact.id}?tab=quotes&preselect=${quote.id}`}
              style={{ color: C.muted, fontSize: 11, letterSpacing: '0.05em' }}
              className="hidden md:inline-flex items-center uppercase hover:text-[#2C3E50] transition-colors">
              Send with other quotes
            </Link>
          )}
          {quote.status === 'draft' && (
            <button onClick={openReview} disabled={isPending || loadingDraft}
              style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <Pencil className="w-3.5 h-3.5" />{loadingDraft ? 'Loading…' : 'Review & send'}
            </button>
          )}
          {quote.status === 'draft' && (
            <button onClick={() => sendQuote()} disabled={isPending}
              style={{ backgroundColor: C.navy, color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <Send className="w-3.5 h-3.5" />Send & notify
            </button>
          )}
          {['sent', 'viewed'].includes(quote.status) && (
            <>
              <button onClick={markApproved} disabled={isPending}
                style={{ backgroundColor: C.sage, color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
                className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                <CheckCircle className="w-3.5 h-3.5" />Mark approved
              </button>
              <button onClick={markDeclined} disabled={isPending}
                style={{ border: '1px solid rgba(220,38,38,0.3)', color: '#dc2626', backgroundColor: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
                className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                <XCircle className="w-3.5 h-3.5" />Mark declined
              </button>
            </>
          )}
          {quote.status === 'approved' && (
            <button onClick={convertToJob} disabled={isPending}
              style={{ backgroundColor: C.sage, color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <CheckCircle className="w-3.5 h-3.5" />Convert to job
            </button>
          )}
          <ShareDocButton
            pdfUrl={`/api/quotes/${quote.id}/pdf`}
            filename={quote.quote_number}
            shareTitle={`Quote ${quote.quote_number}`}
            shareText={`Quote ${quote.quote_number}`}
          />
          <button onClick={copyApprovalLink}
            style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
            className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity">
            <ExternalLink className="w-3.5 h-3.5" />Client link
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', width: 34, height: 34 }} className="flex items-center justify-center hover:opacity-80 transition-opacity" />
              }
            >
              <MoreHorizontal className="w-4 h-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" style={{ backgroundColor: '#fff', border: `1px solid ${C.border}` }} className="rounded-none w-40">
              {quote.status !== 'draft' && contact?.email && (
                <DropdownMenuItem style={{ color: C.fg, fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={openReview}>
                  <Send className="w-3.5 h-3.5 mr-2" />Resend email
                </DropdownMenuItem>
              )}
              <DropdownMenuItem style={{ color: C.fg, fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={() => setEditing(true)}>
                <Edit2 className="w-3.5 h-3.5 mr-2" />Edit quote
              </DropdownMenuItem>
              <DropdownMenuItem style={{ color: C.fg, fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={copyApprovalLink}>
                <Copy className="w-3.5 h-3.5 mr-2" />Copy link
              </DropdownMenuItem>
              <DropdownMenuSeparator style={{ backgroundColor: C.border }} />
              <DropdownMenuItem style={{ color: '#dc2626', fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={deleteQuote}>
                <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Approved → ready to schedule prompt */}
      {quote.status === 'approved' && (
        <div style={{ backgroundColor: 'rgba(118,165,143,0.10)', border: '1px solid rgba(118,165,143,0.28)', padding: '14px 20px' }}>
          <div className="flex items-center gap-2 mb-3">
            <CheckCircle className="w-4 h-4" style={{ color: '#5d8c76' }} />
            <span style={{ color: '#3f6b57', fontSize: 13 }}>
              Approved by the client{quote.deposit_amount > 0 ? ` — a ${formatCurrencyExact(quote.deposit_amount)} deposit invoice will be created` : ''}. Ready to schedule.
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <div>
              <span style={schedLabel}>Date</span>
              <input type="date" value={schedDate} min={melbourneDateOnly()} onChange={e => setSchedDate(e.target.value)}
                style={{ ...schedInput, width: '100%' }} />
            </div>
            <div>
              <span style={schedLabel}>Start</span>
              <input type="time" value={schedTime} onChange={e => setSchedTime(e.target.value)}
                style={{ ...schedInput, width: '100%' }} />
            </div>
            <div>
              <span style={schedLabel}>Duration (min)</span>
              <input type="number" min={15} step={15} value={schedDuration}
                onChange={e => setSchedDuration(Number(e.target.value) || 120)} style={{ ...schedInput, width: '100%' }} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={convertToJob} disabled={isPending}
              style={{ backgroundColor: C.navy, color: '#fff', border: 'none', height: 34, padding: '0 16px', fontSize: 11, letterSpacing: '0.08em', flexShrink: 0 }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-90 transition-opacity disabled:opacity-40">
              <CheckCircle className="w-3.5 h-3.5" />
              {isPending ? 'Creating…' : schedDate ? 'Create & schedule' : 'Create the job'}
            </button>
            <span style={{ color: '#3f6b57', fontSize: 11, opacity: 0.75 }}>
              {schedDate ? 'Goes straight onto the calendar.' : 'No date? Lands in "needs scheduling".'}
            </span>
          </div>
        </div>
      )}

      {/* Timeline strip */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, padding: '12px 20px' }} className="flex flex-wrap gap-6">
        {[
          { label: 'Created', value: formatDate(quote.created_at), color: C.fg },
          quote.sent_at ? { label: 'Sent', value: formatDate(quote.sent_at), color: C.fg } : null,
          quote.valid_until ? { label: 'Valid until', value: formatDate(quote.valid_until), color: new Date(quote.valid_until) < new Date() ? '#dc2626' : C.fg } : null,
          quote.approved_at ? { label: 'Approved', value: formatDate(quote.approved_at), color: C.sage } : null,
          quote.declined_at ? { label: 'Declined', value: formatDate(quote.declined_at), color: '#dc2626' } : null,
          quote.clean_frequency && quote.clean_frequency !== 'oneoff'
            ? { label: 'Frequency', value: FREQ_LABELS[quote.clean_frequency] ?? quote.clean_frequency, color: C.sage } : null,
          viewCount > 0 ? {
            label: viewCount > 1 ? 'Viewed' : 'Viewed',
            value: viewCount > 1 ? `${viewCount}× — reopened${lastViewedAt ? `, last ${formatDate(lastViewedAt)}` : ''}` : `Once${lastViewedAt ? `, ${formatDate(lastViewedAt)}` : ''}`,
            color: viewCount > 1 ? '#b45309' : C.muted,
          } : null,
        ].filter(Boolean).map((item, i) => (
          <div key={i}>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 2 }}>{item!.label}</p>
            <p style={{ color: item!.color, fontSize: 13 }}>{item!.value}</p>
          </div>
        ))}
      </div>

      {/* Quote document — matches the client-facing approval page layout */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, boxShadow: '0 1px 3px rgba(44,62,80,0.05),0 4px 14px rgba(44,62,80,0.04)' }}>
        {/* Company header + quote number */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px', borderBottom: `1px solid ${C.border}` }}>
          <div>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 4 }}>Quote</p>
            <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 24, fontWeight: 300 }}>{quote.quote_number}</p>
          </div>
          {(quote.valid_until || (quote.clean_frequency && quote.clean_frequency !== 'oneoff')) && (
            <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: 10 }}>
              {quote.valid_until && (
                <div>
                  <p style={{ color: C.muted, fontSize: 10, display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end', marginBottom: 4 }}>
                    <Clock style={{ width: 11, height: 11 }} />Valid until
                  </p>
                  <p style={{ fontSize: 12, fontWeight: 500, color: new Date(quote.valid_until) < new Date() ? '#dc2626' : C.navy }}>{formatDate(quote.valid_until)}</p>
                </div>
              )}
              {quote.clean_frequency && quote.clean_frequency !== 'oneoff' && (
                <div>
                  <p style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Frequency</p>
                  <p style={{ fontSize: 12, fontWeight: 500, color: C.sage }}>{FREQ_LABELS[quote.clean_frequency] ?? quote.clean_frequency}</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Prepared for / Service address */}
        {(contact || serviceAddr) && (
          <div style={{ gap: 24, padding: '20px 24px', borderBottom: `1px solid ${C.border}` }} className="grid grid-cols-1 sm:grid-cols-2">
            {contact && (
              <div>
                <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Prepared for</p>
                <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{contact.first_name} {contact.last_name}</p>
                {contact.email && <p style={{ color: C.muted, fontSize: 12 }}>{contact.email}</p>}
                {contact.phone && <p style={{ color: C.muted, fontSize: 12 }}>{contact.phone}</p>}
              </div>
            )}
            {serviceAddr && (
              <div>
                <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Service address</p>
                {serviceAddr.label && <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{serviceAddr.label}</p>}
                {serviceAddr.lines.map((l, i) => <p key={i} style={{ color: i === 0 && !serviceAddr.label ? C.navy : C.muted, fontSize: i === 0 && !serviceAddr.label ? 13 : 12, fontWeight: i === 0 && !serviceAddr.label ? 500 : 400 }}>{l}</p>)}
              </div>
            )}
          </div>
        )}

        {/* Line items */}
        <div style={{ padding: '20px 24px', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: `1px solid ${C.border}`, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', color: C.muted }}>
            <span>Description</span><span>Amount</span>
          </div>
          {(quote.line_items ?? []).map((item, i) => (
            <div key={item.id ?? i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: `1px solid ${C.border}` }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ color: '#4A5A65', fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{item.description}</p>
                <p style={{ color: C.muted, fontSize: 11, marginTop: 3 }}>
                  {item.quantity} × {formatCurrencyExact(item.unit_price)}
                </p>
              </div>
              <p style={{ color: C.navy, fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap' }}>{formatCurrencyExact(item.subtotal)}</p>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div style={{ padding: '16px 24px', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ marginLeft: 'auto', width: '100%', maxWidth: 224 }} className="space-y-2">
            {[['Subtotal', formatCurrencyExact(quote.subtotal)], ...(quote.tax > 0 ? [['GST (10%)', formatCurrencyExact(quote.tax)]] : [])].map(([l, v]) => (
              <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>{l}</span><span>{v}</span></div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
              <span style={{ color: C.navy, fontSize: 14, fontWeight: 600 }}>Total</span>
              <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 18 }}>{formatCurrencyExact(quote.total)}</span>
            </div>
            {quote.deposit_type !== 'none' && quote.deposit_amount > 0 && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 10, fontSize: 12, color: '#b45309', fontWeight: 500 }}>
                  <span>Deposit required{quote.deposit_type === 'percentage' && <span style={{ color: C.muted, fontWeight: 400 }}> ({quote.deposit_value}%)</span>}</span>
                  <span>{formatCurrencyExact(quote.deposit_amount)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.muted }}>
                  <span>Balance on completion</span><span>{formatCurrencyExact(quote.total - quote.deposit_amount)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Notes */}
        {quote.notes_client && (
          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${C.border}` }}>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Notes</p>
            <p style={{ color: '#4A5A65', fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{quote.notes_client}</p>
          </div>
        )}

        {/* Scope of Work — matches the client approval page */}
        {scope && (
          <div style={{ borderBottom: `1px solid ${C.border}` }}>
            <button
              type="button"
              onClick={() => setScopeOpen((o) => !o)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              <span style={{ color: C.navy, fontSize: 12, fontWeight: 500, letterSpacing: '0.04em' }}>Scope of Work — {scope.title}</span>
              <ChevronDown style={{ width: 14, height: 14, color: C.muted, transform: scopeOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
            </button>
            {scopeOpen && (
              <div style={{ padding: '0 24px 20px' }}>
                <p style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>{scope.intro}</p>
                <p style={{ color: C.navy, fontSize: 11, fontWeight: 600, marginBottom: 6 }}>Includes:</p>
                <div>
                  {scope.includes.map((item, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                      <span style={{ color: C.sage, fontSize: 12, lineHeight: 1.6, flexShrink: 0 }}>•</span>
                      <span style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, flex: 1 }}>{item}</span>
                    </div>
                  ))}
                </div>
                {scope.footnote && (
                  <p style={{ color: '#4A5A65', fontSize: 11, lineHeight: 1.6, marginTop: 10, fontStyle: 'italic' }}>{scope.footnote}</p>
                )}
                <p style={{ color: C.navy, fontSize: 11, fontWeight: 600, marginTop: 16, marginBottom: 6 }}>Optional Add-ons (available on request):</p>
                <div>
                  {ADD_ONS.map((item, i) => (
                    <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                      <span style={{ color: C.sage, fontSize: 12, lineHeight: 1.6, flexShrink: 0 }}>•</span>
                      <span style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, flex: 1 }}>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Terms & Conditions */}
        <div style={{ borderBottom: `1px solid ${C.border}` }}>
          <button
            type="button"
            onClick={() => setTermsOpen((o) => !o)}
            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', background: 'none', border: 'none', cursor: 'pointer' }}
          >
            <span style={{ color: C.navy, fontSize: 12, fontWeight: 500, letterSpacing: '0.04em' }}>Terms &amp; Conditions</span>
            <ChevronDown style={{ width: 14, height: 14, color: C.muted, transform: termsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
          </button>
          {termsOpen && (
            <div style={{ padding: '0 24px 20px' }} className="space-y-4">
              {QUOTE_TERMS.map((section) => (
                <div key={section.heading}>
                  <p style={{ color: C.navy, fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{section.heading}</p>
                  {section.blocks.map((block, bi) =>
                    'text' in block ? (
                      <p key={bi} style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, marginBottom: 6 }}>{block.text}</p>
                    ) : (
                      <div key={bi} style={{ marginBottom: 6 }}>
                        {block.bullets.map((b, bj) => (
                          <div key={bj} style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                            <span style={{ color: C.sage, fontSize: 12, lineHeight: 1.6, flexShrink: 0 }}>•</span>
                            <span style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, flex: 1 }}>{b}</span>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Internal notes (staff-only) */}
        {quote.notes_internal && (
          <div style={{ borderBottom: `1px solid ${C.border}`, padding: '16px 24px' }}>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Internal notes</p>
            <p style={{ color: C.muted, fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{quote.notes_internal}</p>
          </div>
        )}
        <div style={{ padding: '20px 24px' }}>
          <QuotePhotos quoteId={quote.id} photos={internalPhotos} onChange={setInternalPhotos} />
        </div>
      </div>

      {emailDraft && (
        <SendEmailModal
          draft={emailDraft}
          sending={isPending}
          onSend={(subject, message, cc) => sendQuote({ subject, message, cc })}
          onClose={() => setEmailDraft(null)}
          previewUrl={`/api/quotes/${quote.id}/preview`}
          pdfUrl={`/api/quotes/${quote.id}/pdf`}
          documentLabel="quote"
        />
      )}
    </div>
  )
}
