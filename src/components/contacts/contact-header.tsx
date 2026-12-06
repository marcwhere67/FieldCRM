'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { createClient } from '@/lib/supabase/client'
import { toast } from 'sonner'
import { MessageSquare, FileText, Receipt, Briefcase, StickyNote, ChevronLeft, Phone, Mail, Pencil, Sparkles, CalendarClock } from 'lucide-react'
import Link from 'next/link'
import { formatCurrency } from '@/lib/format'
import { EditContactModal } from './edit-contact-modal'
import { LogCleanModal } from '@/components/jobs/log-clean-modal'
import { NewInvoiceModal } from '@/components/invoices/new-invoice-modal'
import { QuickScheduleModal } from '@/components/jobs/quick-schedule-modal'

const STATUS_BADGE: Record<string, { bg: string; color: string; border: string }> = {
  lead:     { bg: 'rgba(37,99,235,0.07)',   color: '#2563eb', border: 'rgba(37,99,235,0.18)' },
  prospect: { bg: 'rgba(124,58,237,0.07)',  color: '#7c3aed', border: 'rgba(124,58,237,0.18)' },
  active:   { bg: 'rgba(118,165,143,0.10)', color: '#5d8c76', border: 'rgba(118,165,143,0.28)' },
  inactive: { bg: 'rgba(44,62,80,0.06)',    color: '#4A5A65', border: 'rgba(44,62,80,0.15)' },
  archived: { bg: 'rgba(220,38,38,0.07)',   color: '#dc2626', border: 'rgba(220,38,38,0.18)' },
}

// Lifecycle statuses the user can set directly. 'archived' is deliberately
// excluded — archiving is its own action (sets archived_at + removes the
// contact from the active list); setting status='archived' here would not.
const STATUS_OPTIONS = [
  { value: 'lead', label: 'Lead' },
  { value: 'prospect', label: 'Prospect' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

const AVATAR_COLORS = [
  { bg: 'rgba(118,165,143,0.15)', color: '#5d8c76' },
  { bg: 'rgba(44,62,80,0.10)',    color: '#2C3E50' },
  { bg: 'rgba(124,58,237,0.08)', color: '#7c3aed' },
  { bg: 'rgba(37,99,235,0.08)',   color: '#2563eb' },
]

interface Props {
  contact: {
    id: string
    first_name: string
    last_name: string
    email: string | null
    phone: string | null
    company_name: string | null
    status: string
    tags: string[]
    pipeline_stage_id: string | null
    assigned_to: string | null
    lifetime_value: number
    pipeline_stages: { id: string; name: string; color: string } | null
    users: { id: string; full_name: string } | null
    // Editable-only fields — present because the page selects `*`; used to
    // prefill the edit modal.
    address_line1: string | null
    suburb: string | null
    state: string | null
    postcode: string | null
    source: string | null
    notes: string | null
    // Flat per-clean price for ad-hoc turnover work; null until the first
    // clean is logged. Prefills the Log Clean modal.
    turnover_rate: number | null
    turnover_description: string | null
    // Insurer billing — TAC (SPEC §9); prefills the edit modal.
    tac_claim_number: string | null
    date_of_birth: string | null
    tac_date_of_accident: string | null
    // Per-document-type recipients (2026-12-06); prefills the edit modal.
    quote_email: string | null
    invoice_email: string | null
    cc_email: string | null
  }
  pipelineStages: { id: string; name: string; color: string }[]
  teamMembers: { id: string; full_name: string }[]
  orgId: string
}

export function ContactHeader({ contact, pipelineStages, teamMembers, orgId }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [status, setStatus] = useState(contact.status)
  const [stageId, setStageId] = useState(contact.pipeline_stage_id ?? '')
  const [assignedTo, setAssignedTo] = useState(contact.assigned_to ?? '')
  const [showEdit, setShowEdit] = useState(false)
  const [showLogClean, setShowLogClean] = useState(false)
  const [showNewInvoice, setShowNewInvoice] = useState(false)
  const [showQuoteVisit, setShowQuoteVisit] = useState(false)

  const initials = `${contact.first_name[0]}${contact.last_name[0]}`.toUpperCase()
  const name = `${contact.first_name} ${contact.last_name}`
  const badge = STATUS_BADGE[status] ?? STATUS_BADGE.inactive
  const avatarColor = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length]

  async function updateStatus(value: string | null) {
    if (!value || value === status) return
    const previous = status
    setStatus(value)
    const { error } = await supabase.from('contacts').update({ status: value }).eq('id', contact.id)
    if (error) { setStatus(previous); toast.error('Failed to update status') }
    else { toast.success('Status updated'); router.refresh() }
  }

  async function updateStage(value: string | null) {
    if (!value) return
    setStageId(value)
    const { error } = await supabase.from('contacts').update({ pipeline_stage_id: value }).eq('id', contact.id)
    if (error) toast.error('Failed to update stage')
    else { toast.success('Stage updated'); router.refresh() }
  }

  async function updateAssigned(value: string | null) {
    if (!value) return
    setAssignedTo(value)
    const { error } = await supabase.from('contacts').update({ assigned_to: value }).eq('id', contact.id)
    if (error) toast.error('Failed to update assignment')
    else { toast.success('Assignment updated'); router.refresh() }
  }

  return (
    <div className="space-y-4">
      <Link href="/contacts" style={{ color: '#74808B' }} className="inline-flex items-center gap-1.5 text-xs hover:text-[#2C3E50] transition-colors">
        <ChevronLeft className="w-3.5 h-3.5" />Back to contacts
      </Link>

      {/* Main card */}
      <div style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.09)', boxShadow: '0 1px 3px rgba(44,62,80,0.05),0 4px 14px rgba(44,62,80,0.04)' }} className="p-6">
        <div className="flex flex-col md:flex-row md:items-start gap-5">
          {/* Avatar + name */}
          <div className="flex items-start gap-4 flex-1">
            <div style={{ width: 56, height: 56, backgroundColor: avatarColor.bg, color: avatarColor.color, fontSize: 18, fontWeight: 500, flexShrink: 0 }} className="flex items-center justify-center">
              {initials}
            </div>
            <div>
              <h1 style={{ fontFamily: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)", color: '#2C3E50', fontSize: 28, fontWeight: 300, lineHeight: 1.2 }}>{name}</h1>
              {contact.company_name && (
                <p style={{ color: '#74808B', fontSize: 13, marginTop: 2 }}>{contact.company_name}</p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <span style={{ backgroundColor: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, fontSize: 9, letterSpacing: '0.08em', padding: '2px 8px' }} className="uppercase">{status}</span>
                {contact.tags.map(tag => (
                  <span key={tag} style={{ color: '#4A5A65', backgroundColor: '#EDE8E2', fontSize: 10, letterSpacing: '0.05em', padding: '2px 8px' }}>{tag}</span>
                ))}
              </div>
            </div>
          </div>

          {/* Contact actions */}
          <div className="flex items-center gap-2 shrink-0">
            {contact.phone && (
              <a href={`tel:${contact.phone}`}>
                <button style={{ border: '1px solid rgba(44,62,80,0.15)', color: '#4A5A65', width: 34, height: 34, backgroundColor: '#fff' }} className="flex items-center justify-center hover:bg-[#F5F0EB] transition-colors" title={contact.phone}>
                  <Phone className="w-3.5 h-3.5" />
                </button>
              </a>
            )}
            {contact.email && (
              <a href={`mailto:${contact.email}`}>
                <button style={{ border: '1px solid rgba(44,62,80,0.15)', color: '#4A5A65', width: 34, height: 34, backgroundColor: '#fff' }} className="flex items-center justify-center hover:bg-[#F5F0EB] transition-colors" title={contact.email}>
                  <Mail className="w-3.5 h-3.5" />
                </button>
              </a>
            )}
          </div>
        </div>

        {/* Meta row */}
        <div style={{ borderTop: '1px solid rgba(44,62,80,0.08)', marginTop: 20, paddingTop: 16 }} className="flex flex-wrap gap-5 items-center">
          <div className="flex items-center gap-2">
            <span style={{ color: '#74808B', fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase' }}>Status</span>
            <Select value={status} onValueChange={updateStatus}>
              <SelectTrigger style={{ height: 28, fontSize: 12, backgroundColor: '#F5F0EB', border: '1px solid rgba(44,62,80,0.12)', color: '#2C3E50', minWidth: 120 }} className="rounded-none">
                <SelectValue placeholder="Set status" />
              </SelectTrigger>
              <SelectContent style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.12)' }} className="rounded-none">
                {STATUS_OPTIONS.map(o => (
                  <SelectItem key={o.value} value={o.value} style={{ color: '#1C2A35', fontSize: 12 }}>
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: (STATUS_BADGE[o.value] ?? STATUS_BADGE.inactive).color }} />{o.label}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <span style={{ color: '#74808B', fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase' }}>Stage</span>
            <Select value={stageId} onValueChange={updateStage}>
              <SelectTrigger style={{ height: 28, fontSize: 12, backgroundColor: '#F5F0EB', border: '1px solid rgba(44,62,80,0.12)', color: '#2C3E50', minWidth: 140 }} className="rounded-none">
                <SelectValue placeholder="Select stage" />
              </SelectTrigger>
              <SelectContent style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.12)' }} className="rounded-none">
                {pipelineStages.map(s => (
                  <SelectItem key={s.id} value={s.id} style={{ color: '#1C2A35', fontSize: 12 }}>
                    <span className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />{s.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <span style={{ color: '#74808B', fontSize: 10, letterSpacing: '0.15em', textTransform: 'uppercase' }}>Assigned</span>
            <Select value={assignedTo} onValueChange={updateAssigned}>
              <SelectTrigger style={{ height: 28, fontSize: 12, backgroundColor: '#F5F0EB', border: '1px solid rgba(44,62,80,0.12)', color: '#2C3E50', minWidth: 130 }} className="rounded-none">
                <SelectValue placeholder="Assign" />
              </SelectTrigger>
              <SelectContent style={{ backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.12)' }} className="rounded-none">
                {teamMembers.map(m => (
                  <SelectItem key={m.id} value={m.id} style={{ color: '#1C2A35', fontSize: 12 }}>{m.full_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <p style={{ color: '#74808B', fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 2 }}>Lifetime value</p>
            <p style={{ fontFamily: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)", color: '#2C3E50', fontSize: 22, lineHeight: 1 }}>{formatCurrency(contact.lifetime_value ?? 0)}</p>
          </div>
        </div>

        {/* Action buttons */}
        <div style={{ borderTop: '1px solid rgba(44,62,80,0.08)', marginTop: 16, paddingTop: 16 }} className="flex flex-wrap gap-2">
          {[
            { label: 'Send message', icon: MessageSquare, primary: true,  onClick: () => router.push(`/inbox?contact_id=${contact.id}`) },
            { label: 'New quote',    icon: FileText,      primary: false, onClick: () => router.push(`/quotes/new?contact_id=${contact.id}`) },
            { label: 'New invoice',  icon: Receipt,       primary: false, onClick: () => setShowNewInvoice(true) },
            { label: 'Book job',     icon: Briefcase,     primary: false, onClick: () => router.push(`/jobs/new?contact_id=${contact.id}`) },
            { label: 'Book quote visit', icon: CalendarClock, primary: false, onClick: () => setShowQuoteVisit(true) },
            { label: 'Log clean',    icon: Sparkles,      primary: false, onClick: () => setShowLogClean(true) },
            { label: 'Add note',     icon: StickyNote,    primary: false, onClick: () => router.push(`/contacts/${contact.id}?tab=notes`) },
            { label: 'Edit',         icon: Pencil,        primary: false, onClick: () => setShowEdit(true) },
          ].map(({ label, icon: Icon, primary, onClick }) => (
            <button
              key={label}
              onClick={onClick}
              style={primary
                ? { backgroundColor: '#2C3E50', color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }
                : { backgroundColor: '#fff', color: '#4A5A65', border: '1px solid rgba(44,62,80,0.15)', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }
              }
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity"
            >
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>
      </div>

      {showLogClean && (
        <LogCleanModal
          contactId={contact.id}
          contactName={`${contact.first_name} ${contact.last_name}`.trim()}
          contactEmail={contact.email}
          defaultRate={contact.turnover_rate}
          defaultDescription={contact.turnover_description}
          onClose={() => setShowLogClean(false)}
        />
      )}

      {showEdit && (
        <EditContactModal
          contact={contact}
          pipelineStages={pipelineStages}
          teamMembers={teamMembers}
          onClose={() => setShowEdit(false)}
        />
      )}

      {showNewInvoice && (
        <NewInvoiceModal
          contacts={[{
            id: contact.id, first_name: contact.first_name, last_name: contact.last_name,
            email: contact.email, phone: contact.phone,
          }]}
          defaultContactId={contact.id}
          onClose={() => setShowNewInvoice(false)}
        />
      )}

      {showQuoteVisit && (
        <QuickScheduleModal
          orgId={orgId}
          contacts={[{
            id: contact.id, first_name: contact.first_name, last_name: contact.last_name,
            email: contact.email, phone: contact.phone,
          }]}
          teamMembers={teamMembers}
          initialContactId={contact.id}
          initialCleanType="quote_visit"
          onClose={() => setShowQuoteVisit(false)}
        />
      )}
    </div>
  )
}
