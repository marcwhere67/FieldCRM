'use client'

import { useState, useTransition } from 'react'
import { confirmDialog } from '@/components/ui/confirm-dialog'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { formatCurrencyExact, formatDate, melbourneDateOnly } from '@/lib/format'
import { toast } from 'sonner'
import { ArrowLeft, Send, CheckCircle, Trash2, MoreHorizontal, AlertCircle, FileText, Download, Pencil } from 'lucide-react'
import { SendEmailModal, type EmailDraft } from '@/components/emails/send-email-modal'
import { EditInvoiceModal } from '@/components/invoices/edit-invoice-modal'
import { ShareDocButton } from '@/components/ui/share-doc-button'
import { defaultReceiptMessage, defaultTacReceiptMessage } from '@/lib/emails/invoice-email'
import { resolveServiceAddress, type ServiceAddress } from '@/lib/address'
import { lineItemParts } from '@/lib/line-item'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#74808B', subtle: 'rgba(44,62,80,0.08)',
  border: 'rgba(44,62,80,0.09)', serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

const STATUS_STYLE: Record<string, { bg: string; color: string; border: string }> = {
  draft:   { bg: 'rgba(44,62,80,0.06)',    color: '#4A5A65', border: 'rgba(44,62,80,0.15)' },
  sent:    { bg: 'rgba(37,99,235,0.07)',   color: '#2563eb', border: 'rgba(37,99,235,0.18)' },
  paid:    { bg: 'rgba(118,165,143,0.10)', color: '#5d8c76', border: 'rgba(118,165,143,0.28)' },
  void:    { bg: 'rgba(44,62,80,0.06)',    color: '#74808B', border: 'rgba(44,62,80,0.15)' },
  overdue: { bg: 'rgba(220,38,38,0.07)',   color: '#dc2626', border: 'rgba(220,38,38,0.18)' },
}

interface LineItem {
  item?: string; description: string; quantity: number; unit_price: number; tax_rate: number; subtotal: number
  // TAC-only (SPEC §9).
  tac_code?: string; service_date?: string; duration_hours?: number; qty?: number
}
interface Contact {
  id: string; first_name: string; last_name: string; email: string | null; phone: string | null
  invoice_email?: string | null; cc_email?: string | null
  address_line1?: string | null; address_line2?: string | null; suburb?: string | null; state?: string | null; postcode?: string | null
  // TAC-only (SPEC §9).
  tac_claim_number?: string | null; date_of_birth?: string | null; tac_date_of_accident?: string | null
}
interface Invoice {
  id: string; invoice_number: string | null; invoice_type: string; status: string
  amount_paid: number
  subtotal: number; tax: number; total: number; deposit_credit: number
  due_date: string | null; paid_at: string | null; sent_at: string | null; notes: string | null
  line_items: LineItem[]; stripe_payment_link: string | null; created_at: string
  job_id: string | null; quote_id: string | null
  property_id?: string | null; service_address?: ServiceAddress | null
  is_tac?: boolean; tac_purchase_order?: string | null
  contacts: Contact | Contact[] | null
  jobs: { id: string; title: string } | { id: string; title: string }[] | null
  quotes: { id: string; quote_number: string } | { id: string; quote_number: string }[] | null
}
interface Org {
  name: string; abn: string | null; email: string | null; phone: string | null; address: string | null
  logo_url: string | null; default_payment_terms_days: number | null
  // TAC-only (SPEC §9).
  provider_name?: string | null; provider_type?: string | null; provider_medicare_stem?: string | null
  tac_invoice_email?: string | null
}
interface DepositInvoice { id: string; invoice_number: string; total: number; status: string; paid_at: string | null }
interface Payment { id: string; receipt_number: string | null; amount: number; method: string; recorded_at: string | null; reference: string | null }
interface Props { invoice: Invoice; org: Org | null; orgId: string; depositInvoice: DepositInvoice | null; payments?: Payment[] }

export function InvoiceDetail({ invoice, org, orgId, depositInvoice, payments = [] }: Props) {
  const router = useRouter()
  const supabase = createClient()
  const [isPending, startTransition] = useTransition()

  const contact = Array.isArray(invoice.contacts) ? invoice.contacts[0] : invoice.contacts
  const job = Array.isArray(invoice.jobs) ? invoice.jobs[0] : invoice.jobs
  const quote = Array.isArray(invoice.quotes) ? invoice.quotes[0] : invoice.quotes

  const now = melbourneDateOnly()
  const isOverdue = invoice.status === 'sent' && invoice.due_date && invoice.due_date < now
  const displayStatus = isOverdue ? 'overdue' : invoice.status
  const balanceDue = invoice.total - (invoice.deposit_credit ?? 0)
  const st = STATUS_STYLE[displayStatus] ?? STATUS_STYLE.draft

  // Where a receipt for this invoice is allowed to go. On a TAC invoice the TAC
  // paid, so the receipt goes to the TAC's own address — never to the injured
  // client on contact_id, who paid nothing and whose claim number the receipt
  // carries. Mirrors resolveReceiptTarget() on the server (src/lib/receipts.ts).
  // The domain check is inline rather than imported from validation/tac so zod
  // stays out of the client bundle (same approach as business-settings.tsx).
  const tacReceiptEmail = (org?.tac_invoice_email ?? '').trim().toLowerCase()
  const tacReceiptOk = tacReceiptEmail.endsWith('@tac.vic.gov.au')
  const receiptTo = invoice.is_tac
    ? (tacReceiptOk ? tacReceiptEmail : null)
    : ((contact?.invoice_email?.trim() || contact?.email?.trim()) ?? null)

  const [showPayment, setShowPayment] = useState(false)
  // Idempotency key: minted once when the modal opens, reused on every retry so
  // a double-tap or retry-after-timeout can't record the payment twice.
  const [payRequestId, setPayRequestId] = useState<string | null>(null)
  const [payForm, setPayForm] = useState({
    amount: balanceDue.toFixed(2),
    payment_date: now,
    method: 'bank_transfer',
    reference: invoice.invoice_number ?? '',
    note: '',
    send_receipt: !!receiptTo,
  })
  const setPay = (k: string, v: string | boolean) => setPayForm(f => ({ ...f, [k]: v }))
  // Editable receipt message. null = untouched → track the amount live.
  const [receiptMsg, setReceiptMsg] = useState<string | null>(null)
  const defaultReceiptMsg = invoice.is_tac
    ? defaultTacReceiptMessage({
        paidLine: formatCurrencyExact(Number(payForm.amount) || 0),
        invoiceNumber: invoice.invoice_number ?? '',
        clientName: [contact?.first_name, contact?.last_name].filter(Boolean).join(' ').trim(),
        claimNumber: contact?.tac_claim_number ?? null,
      })
    : defaultReceiptMessage({
        firstName: contact?.first_name?.trim(),
        paidLine: formatCurrencyExact(Number(payForm.amount) || 0),
        invoiceNumber: invoice.invoice_number ?? '',
      })
  const receiptValue = receiptMsg ?? defaultReceiptMsg

  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null)
  const [loadingDraft, setLoadingDraft] = useState(false)
  const [showEdit, setShowEdit] = useState(false)

  // After amending an already-sent invoice, prompt to re-send the corrected PDF.
  function onInvoiceEdited() {
    const wasSent = ['sent', 'viewed', 'overdue'].includes(invoice.status)
    setShowEdit(false)
    router.refresh()
    if (wasSent) openReview()
  }

  function markSent(override?: { subject: string; message: string; cc?: string }) {
    // A TAC invoice goes to the insurer, so the client's email is irrelevant
    // and often absent (SPEC §9).
    if (!invoice.is_tac && !contact?.email) { toast.error('Contact has no email address'); return }
    startTransition(async () => {
      const res = await fetch(`/api/invoices/${invoice.id}/send`, {
        method: 'POST',
        ...(override && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(override) }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { toast.error(data?.error ?? 'Failed to send invoice'); return }
      toast.success(`Invoice emailed to ${data?.sentTo ?? contact?.email ?? 'the recipient'}`)
      // Non-blocking compliance advisories (e.g. no-ABN withholding).
      if (Array.isArray(data?.warnings)) {
        for (const w of data.warnings as string[]) toast.warning(w, { duration: 8000 })
      }
      setEmailDraft(null); router.refresh()
    })
  }

  async function openReview() {
    if (!invoice.is_tac && !contact?.email) { toast.error('Contact has no email address'); return }
    setLoadingDraft(true)
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/send`)
      const data = await res.json()
      if (!res.ok) { toast.error(data.error ?? 'Could not load the email'); return }
      setEmailDraft(data)
    } finally {
      setLoadingDraft(false)
    }
  }

  async function recordPayment() {
    if (!(Number(payForm.amount) > 0)) { toast.error('Enter an amount greater than zero'); return }
    startTransition(async () => {
      const res = await fetch(`/api/invoices/${invoice.id}/payment`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payForm, client_request_id: payRequestId, receipt_message: payForm.send_receipt ? receiptValue : undefined }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { toast.error(data?.error ?? 'Failed to record payment'); return }
      const msg = data.status === 'paid' ? 'Payment recorded — invoice paid in full' : `Payment recorded — ${formatCurrencyExact(data.balance_remaining)} remaining`
      if (data.receipt_warning) toast.warning(`${msg}. Receipt email failed: ${data.receipt_warning}`)
      else if (data.receipt_sent_to) toast.success(`${msg} — receipt sent to ${data.receipt_sent_to}`)
      else toast.success(msg)
      setShowPayment(false); router.refresh()
    })
  }

  function resendReceipt(paymentId: string) {
    startTransition(async () => {
      const res = await fetch(`/api/payments/${paymentId}/send`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (!res.ok) { toast.error(data?.error ?? 'Failed to resend receipt'); return }
      toast.success(data?.sent_to ? `Receipt resent to ${data.sent_to}` : 'Receipt resent')
    })
  }

  async function voidInvoice() {
    if (!(await confirmDialog({ message: 'Void this invoice? This cannot be undone.', danger: true, confirmText: 'Void' }))) return
    startTransition(async () => {
      const { error } = await supabase.from('invoices').update({ status: 'void' }).eq('id', invoice.id)
      if (error) { toast.error('Failed to void'); return }
      toast.success('Invoice voided'); router.refresh()
    })
  }

  // (SPEC §10 A / §9) A draft for a client whose work the TAC pays, raised
  // before the bill-to was set — from a converted job, say. Flipping it here
  // means the send goes to the insurer rather than to the injured client, and
  // saves opening the editor just to tick one box.
  async function billToTac() {
    if (!(await confirmDialog({
      message: 'Bill this invoice to the TAC instead of the client? It will be sent to the TAC on their template.',
      confirmText: 'Bill to TAC',
    }))) return
    startTransition(async () => {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ line_items: invoice.line_items, is_tac: true }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { toast.error(data?.error ?? 'Could not switch this invoice to TAC'); return }
      toast.success('Invoice is now billed to the TAC')
      router.refresh()
    })
  }

  async function deleteInvoice() {
    if (!canDelete) { toast.error('Numbered invoices can’t be deleted — void it instead'); return }
    const who = contact ? `${contact.first_name} ${contact.last_name}`.trim() : 'this client'
    if (!(await confirmDialog({
      message: `Delete this draft invoice for ${who} (${formatCurrencyExact(invoice.total)})? This cannot be undone.`,
      danger: true,
      confirmText: 'Delete draft',
    }))) return
    startTransition(async () => {
      // Via the API, not a direct table delete: a draft converted from a job is
      // still referenced by jobs.invoice_id (RESTRICT), so the route unlinks the
      // job — handing it back as invoiceable — before deleting (SPEC §10 D).
      const res = await fetch(`/api/invoices/${invoice.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => null)
      if (!res.ok) { toast.error(data?.error ?? 'Failed to delete'); return }
      toast.success('Draft invoice deleted'); router.push('/invoices')
    })
  }

  // The review-and-send action stays a top-level button for the whole life of
  // the invoice, not just while it is a draft — previously it vanished the
  // moment an invoice was sent, leaving only a "Resend" item hidden in the ⋯
  // menu. Void and fully-paid invoices have nothing left to send.
  const hasRecipient = invoice.is_tac || !!contact?.email
  const canSend = !['void', 'paid'].includes(invoice.status) && hasRecipient
  const isFirstSend = invoice.status === 'draft'
  const sendLabel = isFirstSend
    ? (invoice.is_tac ? 'Send to TAC' : 'Send invoice')
    : (invoice.is_tac ? 'Review & resend to TAC' : 'Review & resend')
  const canMarkPaid = ['sent', 'overdue', 'partial'].includes(displayStatus)
  const canVoid = !['void', 'paid'].includes(invoice.status)
  // Amend line items (scope changes / add-ons) only while unpaid and not void.
  // A paid/part-paid invoice stays as issued — extra work goes on a new invoice.
  const canEdit = Number(invoice.amount_paid ?? 0) === 0 && invoice.status !== 'void'
  // Only an unsent draft that never drew a number may be hard-deleted -- deleting
  // a numbered invoice would leave a permanent gap in the sequence. Numbered
  // invoices must be cancelled via Void, which keeps the number on the books.
  const canDelete = invoice.status === 'draft' && !invoice.invoice_number

  return (
    <div style={{ maxWidth: 896 }} className="space-y-5">
      <Link href="/invoices" style={{ color: C.muted }} className="inline-flex items-center gap-1.5 text-xs hover:text-[#2C3E50] transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" />Back to invoices
      </Link>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 style={{ fontFamily: C.serif, color: C.navy, fontSize: 28, fontWeight: 300 }}>{invoice.invoice_number ?? 'Draft'}</h1>
            <span style={{ backgroundColor: st.bg, color: st.color, border: `1px solid ${st.border}`, fontSize: 9, letterSpacing: '0.1em', padding: '3px 10px' }} className="uppercase">{displayStatus}</span>
            {invoice.invoice_type !== 'standard' && (
              <span style={{ backgroundColor: 'rgba(180,83,9,0.08)', color: '#b45309', border: '1px solid rgba(180,83,9,0.18)', fontSize: 9, letterSpacing: '0.1em', padding: '3px 10px' }} className="uppercase">{invoice.invoice_type}</span>
            )}
          </div>
          {contact && (
            <Link href={`/contacts/${contact.id}`} style={{ color: C.muted, fontSize: 13 }} className="hover:text-[#2C3E50] transition-colors">
              {contact.first_name} {contact.last_name}
            </Link>
          )}
          <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }} className="flex items-center gap-3">
            {job && <Link href={`/jobs/${job.id}`} style={{ color: C.muted }} className="hover:text-[#2C3E50] transition-colors">Job: {job.title}</Link>}
            {quote && <Link href={`/quotes/${quote.id}`} style={{ color: C.muted }} className="hover:text-[#2C3E50] transition-colors">Quote: {quote.quote_number}</Link>}
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {canSend && (
            <button onClick={openReview} disabled={isPending || loadingDraft}
              style={{ backgroundColor: '#2563eb', color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <Send className="w-3.5 h-3.5" />{loadingDraft ? 'Loading…' : sendLabel}
            </button>
          )}
          {canMarkPaid && (
            <button onClick={() => { setPayForm(f => ({ ...f, amount: balanceDue.toFixed(2) })); setPayRequestId(crypto.randomUUID()); setShowPayment(true) }} disabled={isPending}
              style={{ backgroundColor: C.sage, color: '#fff', padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em' }}
              className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
              <CheckCircle className="w-3.5 h-3.5" />Record payment
            </button>
          )}
          <ShareDocButton
            pdfUrl={`/api/invoices/${invoice.id}/pdf`}
            filename={invoice.invoice_number ?? 'Invoice'}
            shareTitle={`Invoice ${invoice.invoice_number ?? ''}`.trim()}
            shareText={`Invoice ${invoice.invoice_number ?? ''}`.trim()}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <button style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', width: 34, height: 34 }} className="flex items-center justify-center hover:opacity-80 transition-opacity" />
              }
            >
              <MoreHorizontal className="w-4 h-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" style={{ backgroundColor: '#fff', border: `1px solid ${C.border}` }} className="rounded-none w-44">
              {canEdit && (
                <DropdownMenuItem style={{ color: '#4A5A65', fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={() => setShowEdit(true)}>
                  <Pencil className="w-3.5 h-3.5 mr-2" />Edit invoice
                </DropdownMenuItem>
              )}
              {canVoid && (
                <DropdownMenuItem style={{ color: '#b45309', fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={voidInvoice}>
                  <FileText className="w-3.5 h-3.5 mr-2" />Void invoice
                </DropdownMenuItem>
              )}
              {canDelete && (
                <>
                  <DropdownMenuSeparator style={{ backgroundColor: C.border }} />
                  <DropdownMenuItem style={{ color: '#dc2626', fontSize: 12 }} className="cursor-pointer hover:bg-[#F5F0EB]" onClick={deleteInvoice}>
                    <Trash2 className="w-3.5 h-3.5 mr-2" />Delete
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Overdue warning */}
      {isOverdue && (
        <div style={{ backgroundColor: 'rgba(220,38,38,0.06)', border: '1px solid rgba(220,38,38,0.2)', padding: '12px 16px' }} className="flex items-center gap-3">
          <AlertCircle className="w-4 h-4 shrink-0" style={{ color: '#dc2626' }} />
          <p style={{ color: '#dc2626', fontSize: 13 }}>This invoice was due {formatDate(invoice.due_date!)} and is overdue.</p>
        </div>
      )}

      {/* Deposit info */}
      {depositInvoice && (
        <div style={{
          backgroundColor: depositInvoice.status === 'paid' ? 'rgba(118,165,143,0.08)' : 'rgba(180,83,9,0.06)',
          border: `1px solid ${depositInvoice.status === 'paid' ? 'rgba(118,165,143,0.25)' : 'rgba(180,83,9,0.2)'}`,
          padding: '12px 16px',
        }} className="flex items-center gap-3">
          <CheckCircle className="w-4 h-4 shrink-0" style={{ color: depositInvoice.status === 'paid' ? C.sage : '#b45309' }} />
          <p style={{ color: depositInvoice.status === 'paid' ? '#5d8c76' : '#b45309', fontSize: 13 }}>
            Deposit invoice {depositInvoice.invoice_number} — {formatCurrencyExact(depositInvoice.total)}
            {depositInvoice.status === 'paid' ? ` paid ${formatDate(depositInvoice.paid_at!)}` : ' — awaiting payment'}
          </p>
          <Link href={`/invoices/${depositInvoice.id}`} style={{ marginLeft: 'auto', color: C.muted, fontSize: 11 }} className="hover:text-[#2C3E50] transition-colors">View →</Link>
        </div>
      )}

      {/* Invoice document */}
      <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, boxShadow: '0 1px 3px rgba(44,62,80,0.05),0 4px 14px rgba(44,62,80,0.04)' }}>
        {/* Company header */}
        <div style={{ borderBottom: `1px solid ${C.border}`, padding: '24px' }} className="flex items-start justify-between">
          <div>
            {org?.logo_url && <img src={org.logo_url} alt={org.name} style={{ height: 48, width: 'auto', marginBottom: 10 }} />}
            <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 20, fontWeight: 400 }}>{org?.name}</p>
            {org?.abn && <p style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>ABN {org.abn}</p>}
            {org?.email && <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 4 }}>{org.email}</p>}
            {org?.phone && <p style={{ color: '#4A5A65', fontSize: 12 }}>{org.phone}</p>}
          </div>
          <div className="text-right">
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 4 }}>
              {invoice.invoice_type === 'deposit' ? 'Deposit Invoice' : invoice.invoice_type === 'final' ? 'Final Invoice' : 'Invoice'}
            </p>
            <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 22 }}>{invoice.invoice_number ?? 'Draft'}</p>
          </div>
        </div>

        {/* A TAC client's invoice that is still addressed to the client. Shown
            only while it is an unsent draft, because after a send the document
            has already gone and the bill-to is part of the record. */}
        {!invoice.is_tac && invoice.status === 'draft' && !invoice.sent_at && contact?.tac_claim_number && (
          <div style={{ borderBottom: `1px solid ${C.border}`, padding: '14px 24px', backgroundColor: '#F3F7F5', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <p style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.5 }}>
              This client has a TAC claim on file ({contact.tac_claim_number}), but the invoice is
              addressed to them. Billing it to the TAC sends it to the insurer instead.
            </p>
            <button
              type="button"
              onClick={billToTac}
              disabled={isPending}
              style={{ padding: '7px 14px', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', backgroundColor: C.navy, color: '#fff', border: 'none', cursor: 'pointer', flexShrink: 0 }}
            >
              Bill to TAC
            </button>
          </div>
        )}

        {/* Dates */}
        <div style={{ borderBottom: `1px solid ${C.border}`, padding: '20px 24px' }} className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Bill to</p>
            {invoice.is_tac ? (
              <>
                <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>TAC</p>
                <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 2 }}>GPO Box 2751</p>
                <p style={{ color: '#4A5A65', fontSize: 12 }}>Melbourne VIC 3001</p>
                {invoice.tac_purchase_order && (
                  <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 6 }}>PO {invoice.tac_purchase_order}</p>
                )}
              </>
            ) : contact ? (
              <>
                <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>{contact.first_name} {contact.last_name}</p>
                {(() => {
                  const resolved = resolveServiceAddress(invoice.service_address, contact)
                  if (!resolved) return null
                  return (
                    <div style={{ marginTop: 2 }}>
                      {resolved.label && <p style={{ color: '#4A5A65', fontSize: 12, fontWeight: 500 }}>{resolved.label}</p>}
                      {resolved.lines.map((l, i) => <p key={i} style={{ color: '#4A5A65', fontSize: 12 }}>{l}</p>)}
                    </div>
                  )
                })()}
                {contact.email && <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 2 }}>{contact.email}</p>}
                {contact.phone && <p style={{ color: '#4A5A65', fontSize: 12 }}>{contact.phone}</p>}
              </>
            ) : <p style={{ color: C.muted }}>—</p>}
          </div>
          <div>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Invoice date</p>
            <p style={{ color: C.fg, fontSize: 13 }}>{formatDate(invoice.created_at)}</p>
          </div>
          <div>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Due date</p>
            <p style={{ color: invoice.due_date && invoice.due_date < now && invoice.status !== 'paid' ? '#dc2626' : C.fg, fontSize: 13 }}>
              {invoice.due_date ? formatDate(invoice.due_date) : '—'}
            </p>
          </div>
        </div>

        {/* Client + provider details — TAC only (SPEC §9). The client is the
            injured person: identified on the invoice, never the payer. */}
        {invoice.is_tac && (
          <div style={{ borderBottom: `1px solid ${C.border}`, padding: '20px 24px' }} className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Client details</p>
              <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>{contact ? `${contact.first_name} ${contact.last_name}` : '—'}</p>
              <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 4 }}>
                Claim {contact?.tac_claim_number || <span style={{ color: '#b45309' }}>not set</span>}
              </p>
              <p style={{ color: '#4A5A65', fontSize: 12 }}>
                DOB {contact?.date_of_birth ? formatDate(contact.date_of_birth) : <span style={{ color: '#b45309' }}>not set</span>}
              </p>
              {contact?.tac_date_of_accident && (
                <p style={{ color: '#4A5A65', fontSize: 12 }}>Accident {formatDate(contact.tac_date_of_accident)}</p>
              )}
            </div>
            <div>
              <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Provider details</p>
              <p style={{ color: C.navy, fontSize: 14, fontWeight: 500 }}>{org?.provider_name || org?.name || '—'}</p>
              <p style={{ color: '#4A5A65', fontSize: 12, marginTop: 4 }}>
                {org?.provider_type || <span style={{ color: '#b45309' }}>Provider type not set — Settings</span>}
              </p>
              {org?.provider_medicare_stem && (
                <p style={{ color: '#4A5A65', fontSize: 12 }}>Medicare stem {org.provider_medicare_stem}</p>
              )}
            </div>
          </div>
        )}

        {/* Line items */}
        <div style={{ borderBottom: `1px solid ${C.border}`, padding: '20px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 10, borderBottom: `1px solid ${C.border}`, color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' }}>
            <span>Item</span><span>Amount</span>
          </div>
          {(invoice.line_items ?? []).map((line, i) => {
            const { item, detail } = lineItemParts(line)
            return (
              <div key={i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: `1px solid ${C.subtle}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ color: C.navy, fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>{item}</p>
                  {detail && <p style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.45, marginTop: 2 }}>{detail}</p>}
                  <p style={{ color: C.muted, fontSize: 11, marginTop: 3 }}>{line.quantity} × {formatCurrencyExact(line.unit_price)}</p>
                  {invoice.is_tac && (
                    <p style={{ color: C.muted, fontSize: 11, marginTop: 2 }}>
                      {line.tac_code ? `Item ${line.tac_code}` : <span style={{ color: '#b45309' }}>No item no.</span>}
                      {line.service_date ? ` · ${formatDate(line.service_date)}` : ''}
                      {line.duration_hours ? ` · ${line.duration_hours} hr${line.duration_hours === 1 ? '' : 's'}` : ''}
                    </p>
                  )}
                </div>
                <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 15, whiteSpace: 'nowrap' }}>{formatCurrencyExact(line.subtotal)}</p>
              </div>
            )
          })}
        </div>

        {/* Totals */}
        <div style={{ borderBottom: `1px solid ${C.border}`, padding: '20px 24px' }}>
          <div style={{ marginLeft: 'auto', width: '100%', maxWidth: 256 }} className="space-y-2">
            <div className="flex justify-between" style={{ fontSize: 13 }}>
              <span style={{ color: '#4A5A65' }}>Subtotal</span>
              <span style={{ color: '#4A5A65' }}>{formatCurrencyExact(invoice.subtotal)}</span>
            </div>
            {invoice.tax > 0 && (
              <div className="flex justify-between" style={{ fontSize: 13 }}>
                <span style={{ color: '#4A5A65' }}>GST (10%)</span>
                <span style={{ color: '#4A5A65' }}>{formatCurrencyExact(invoice.tax)}</span>
              </div>
            )}
            <div className="flex justify-between" style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, marginTop: 4 }}>
              <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 17 }}>Total</span>
              <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 17 }}>{formatCurrencyExact(invoice.total)}</span>
            </div>
            {(invoice.deposit_credit ?? 0) > 0 && (
              <>
                <div className="flex justify-between" style={{ fontSize: 13 }}>
                  <span style={{ color: C.sage }}>Deposit paid</span>
                  <span style={{ color: C.sage }}>− {formatCurrencyExact(invoice.deposit_credit)}</span>
                </div>
                <div className="flex justify-between" style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, marginTop: 4 }}>
                  <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 17 }}>Balance due</span>
                  <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 17 }}>{formatCurrencyExact(balanceDue)}</span>
                </div>
              </>
            )}
          </div>
        </div>

        {invoice.notes && (
          <div style={{ padding: '20px 24px' }}>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', marginBottom: 8 }}>Notes</p>
            <p style={{ color: '#4A5A65', fontSize: 13, lineHeight: 1.6 }} className="whitespace-pre-wrap">{invoice.notes}</p>
          </div>
        )}
      </div>

      {/* Payment history */}
      {payments.length > 0 && (
        <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}` }}>
          <div style={{ borderBottom: `1px solid ${C.border}`, padding: '14px 24px' }}>
            <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase' }}>Payments</p>
          </div>
          {payments.map(p => (
            <div key={p.id} style={{ borderBottom: `1px solid ${C.border}`, padding: '12px 24px' }} className="flex items-center gap-4 flex-wrap">
              <span style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{formatCurrencyExact(p.amount)}</span>
              <span style={{ color: '#4A5A65', fontSize: 12 }}>{p.recorded_at ? formatDate(p.recorded_at) : '—'}</span>
              <span style={{ color: C.muted, fontSize: 12 }} className="capitalize">{p.method.replace(/_/g, ' ')}</span>
              {p.reference && <span style={{ color: C.muted, fontSize: 12 }}>Ref: {p.reference}</span>}
              <div style={{ marginLeft: 'auto' }} className="flex items-center gap-2">
                {receiptTo && (
                  <button onClick={() => resendReceipt(p.id)} disabled={isPending}
                    style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '5px 12px', fontSize: 10, letterSpacing: '0.08em' }}
                    className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                    <Send className="w-3 h-3" />Resend
                  </button>
                )}
                {p.receipt_number && (
                  <a href={`/api/payments/${p.id}/pdf`} download
                    style={{ border: `1px solid ${C.border}`, color: '#4A5A65', backgroundColor: '#fff', padding: '5px 12px', fontSize: 10, letterSpacing: '0.08em', textDecoration: 'none' }}
                    className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity">
                    <Download className="w-3 h-3" />{p.receipt_number}
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showPayment && (
        <div onClick={() => !isPending && setShowPayment(false)}
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: 420, padding: 24 }}>
            <h3 style={{ fontFamily: C.serif, color: C.navy, fontSize: 20, fontWeight: 300, marginBottom: 4 }}>Record Payment</h3>
            <p style={{ color: C.muted, fontSize: 12, marginBottom: 18 }}>Invoice {invoice.invoice_number ?? 'Draft'} · {formatCurrencyExact(balanceDue)} owing</p>

            {(() => {
              const lbl = { color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' as const, marginBottom: 6, display: 'block' as const }
              const inp = { backgroundColor: '#fff', border: `1px solid rgba(44,62,80,0.15)`, borderRadius: 0, color: C.fg, fontSize: 13, height: 36, width: '100%', padding: '0 10px', outline: 'none' as const }
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label style={lbl}>Amount</label>
                      <input type="number" step="0.01" min="0" value={payForm.amount} onChange={e => setPay('amount', e.target.value)} style={inp} />
                    </div>
                    <div>
                      <label style={lbl}>Date</label>
                      <input type="date" value={payForm.payment_date} onChange={e => setPay('payment_date', e.target.value)} style={inp} />
                    </div>
                  </div>
                  <div>
                    <label style={lbl}>Method</label>
                    <select value={payForm.method} onChange={e => setPay('method', e.target.value)} style={{ ...inp, appearance: 'auto' as const }}>
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="cash">Cash</option>
                      <option value="card">Card</option>
                      <option value="cheque">Cheque</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label style={lbl}>Reference</label>
                    <input value={payForm.reference} onChange={e => setPay('reference', e.target.value)} style={inp} />
                  </div>
                  <div>
                    <label style={lbl}>Note (optional)</label>
                    <input value={payForm.note} onChange={e => setPay('note', e.target.value)} style={inp} />
                  </div>
                  {receiptTo && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: C.fg, cursor: 'pointer' }}>
                      <input type="checkbox" checked={payForm.send_receipt} onChange={e => setPay('send_receipt', e.target.checked)} />
                      {invoice.is_tac ? <>Email receipt to TAC ({receiptTo})</> : <>Email receipt to {receiptTo}</>}
                    </label>
                  )}
                  {invoice.is_tac && !receiptTo && (
                    <div style={{ backgroundColor: '#FFFBEB', border: '1px solid #FDE68A', padding: '10px 12px' }}>
                      <p style={{ color: '#92400E', fontSize: 12, lineHeight: 1.5 }}>
                        {tacReceiptEmail
                          ? <>The TAC invoice address (<strong>{tacReceiptEmail}</strong>) isn&rsquo;t a @tac.vic.gov.au address, so no receipt will be emailed. Fix it in Settings &rarr; Business &rarr; TAC Invoicing.</>
                          : <>No TAC invoice address is set, so no receipt will be emailed. Add it in Settings &rarr; Business &rarr; TAC Invoicing.</>}
                        {' '}The payment will still be recorded and the receipt PDF is downloadable from the payment history.
                      </p>
                      <p style={{ color: '#92400E', fontSize: 11, marginTop: 6 }}>
                        A receipt is never sent to the client on a TAC invoice &mdash; the TAC paid, and the receipt carries the client&rsquo;s claim number.
                      </p>
                    </div>
                  )}
                  {invoice.is_tac && receiptTo && payForm.send_receipt && (
                    <p style={{ color: C.muted, fontSize: 11, lineHeight: 1.5 }}>
                      Goes to the TAC, not {contact ? `${contact.first_name} ${contact.last_name}`.trim() : 'the client'} &mdash; the TAC is the payer.
                    </p>
                  )}
                  {receiptTo && payForm.send_receipt && (
                    <div>
                      <label style={lbl}>Receipt message</label>
                      <textarea value={receiptValue} onChange={e => setReceiptMsg(e.target.value)} rows={5}
                        style={{ ...inp, height: 'auto', padding: '8px 10px', lineHeight: 1.5, resize: 'vertical', fontFamily: 'inherit' }} />
                      <p style={{ color: C.muted, fontSize: 10, marginTop: 4 }}>Your logo, the paid/balance line and sign-off are added automatically. The receipt PDF will be attached.</p>
                    </div>
                  )}
                </div>
              )
            })()}

            <div className="flex justify-end gap-2" style={{ marginTop: 20 }}>
              <button onClick={() => setShowPayment(false)} disabled={isPending}
                style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: '#fff', padding: '8px 16px', fontSize: 11, letterSpacing: '0.08em' }}
                className="uppercase hover:opacity-80 transition-opacity disabled:opacity-40">Cancel</button>
              <button onClick={recordPayment} disabled={isPending}
                style={{ backgroundColor: C.sage, color: '#fff', padding: '8px 16px', fontSize: 11, letterSpacing: '0.08em' }}
                className="uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
                {isPending ? 'Recording…' : 'Record payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {emailDraft && (
        <SendEmailModal
          draft={emailDraft}
          sending={isPending}
          onSend={(subject, message, cc) => markSent({ subject, message, cc })}
          onClose={() => setEmailDraft(null)}
          previewUrl={`/api/invoices/${invoice.id}/preview`}
          pdfUrl={`/api/invoices/${invoice.id}/pdf`}
          documentLabel="invoice"
        />
      )}

      {showEdit && (
        <EditInvoiceModal
          invoiceId={invoice.id}
          invoiceNumber={invoice.invoice_number}
          initialLines={invoice.line_items}
          contactId={contact?.id ?? ''}
          initialPropertyId={invoice.property_id}
          initialServiceAddress={invoice.service_address}
          initialIsTac={invoice.is_tac}
          initialPurchaseOrder={invoice.tac_purchase_order}
          onClose={() => setShowEdit(false)}
          onSaved={onInvoiceEdited}
        />
      )}
    </div>
  )
}
