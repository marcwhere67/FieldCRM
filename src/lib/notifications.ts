// Central catalogue of push-notification events + their routing rules. Every
// call site builds its payload here so the copy and "who gets pinged" logic
// live in ONE place. All functions are best-effort (sendPushToOrg never throws).
//
// Routing model (Marc's call 2026-11-26 — role-based, one on/off switch per
// device): office staff get the money/customer signals; field crew only get
// work assigned to them. We never ping the person who performed the action.
import { sendPushToOrg } from '@/lib/push'
import { formatCurrency, formatCurrencyExact } from '@/lib/format'

// Office = who runs the business and chases money/leads/quotes.
const OFFICE_ROLES = ['admin', 'manager']

// --- Leads ---------------------------------------------------------------

export function notifyNewLeadPush(orgId: string, lead: { name: string; serviceType?: string | null; phone?: string | null }): Promise<void> {
  return sendPushToOrg(orgId, {
    title: `New lead: ${lead.name}`,
    body: [lead.serviceType, lead.phone].filter(Boolean).join(' · ') || 'New website enquiry',
    url: '/pipeline',
    tag: 'fieldcrm-lead',
  }, { roles: OFFICE_ROLES })
}

// --- Quotes --------------------------------------------------------------

export function notifyQuoteDecision(
  orgId: string,
  quote: { quoteNumber: string; customerName: string; total: number; accepted: boolean },
): Promise<void> {
  const verb = quote.accepted ? 'accepted ✅' : 'declined'
  return sendPushToOrg(orgId, {
    title: `Quote ${verb}: ${quote.customerName}`,
    body: `${quote.quoteNumber} · ${formatCurrency(quote.total)}`,
    url: '/quotes',
    tag: `fieldcrm-quote-${quote.quoteNumber}`,
  }, { roles: OFFICE_ROLES })
}

export function notifyQuoteReopenedPush(orgId: string, quoteNumber: string): Promise<void> {
  return sendPushToOrg(orgId, {
    title: 'Quote reopened 👀',
    body: `${quoteNumber} was opened again — a good moment to call.`,
    url: '/quotes',
    tag: `fieldcrm-quote-${quoteNumber}`,
  }, { roles: OFFICE_ROLES })
}

// --- Payments ------------------------------------------------------------

export function notifyPaymentReceived(
  orgId: string,
  payment: { customerName: string; amount: number; invoiceNumber: string; fullyPaid: boolean },
): Promise<void> {
  return sendPushToOrg(orgId, {
    title: `Payment received: ${formatCurrencyExact(payment.amount)}`,
    body: `${payment.customerName} · ${payment.invoiceNumber}${payment.fullyPaid ? ' · paid in full' : ' · partial'}`,
    url: '/invoices',
    tag: `fieldcrm-pay-${payment.invoiceNumber}`,
  }, { roles: OFFICE_ROLES })
}

// --- Jobs ----------------------------------------------------------------

// A field job is finished — tells the office it's ready to invoice. Skips the
// person who completed it.
export function notifyJobCompleted(
  orgId: string,
  job: { title: string; customerName?: string | null; jobId: string },
  completedByUserId: string,
): Promise<void> {
  return sendPushToOrg(orgId, {
    title: 'Job completed',
    body: [job.title, job.customerName].filter(Boolean).join(' · ') || 'A job was marked complete',
    url: `/jobs/${job.jobId}`,
    tag: `fieldcrm-job-${job.jobId}`,
  }, { roles: OFFICE_ROLES, excludeUserId: completedByUserId })
}

// 24-hours-ahead heads-up for a job happening tomorrow. Sent once per job —
// see reminder_sent_at in src/lib/job-reminders.ts for the idempotency guard.
export function notifyJobReminder(
  orgId: string,
  job: { title: string; customerName?: string | null; jobId: string; whenLabel: string },
): Promise<void> {
  return sendPushToOrg(orgId, {
    title: `Tomorrow: ${job.title}`,
    body: [job.whenLabel, job.customerName].filter(Boolean).join(' · '),
    url: `/jobs/${job.jobId}`,
    tag: `fieldcrm-reminder-${job.jobId}`,
  }, { roles: OFFICE_ROLES })
}

// A job was assigned to crew — pings only the assigned members (not whoever
// created/assigned it).
export function notifyJobAssigned(
  orgId: string,
  job: { title: string; when?: string | null; jobId: string },
  assignedUserIds: string[],
  assignedByUserId: string,
): Promise<void> {
  if (assignedUserIds.length === 0) return Promise.resolve()
  return sendPushToOrg(orgId, {
    title: 'New job assigned to you',
    body: [job.title, job.when].filter(Boolean).join(' · ') || 'You have a new job',
    url: `/jobs/${job.jobId}`,
    tag: `fieldcrm-job-${job.jobId}`,
  }, { userIds: assignedUserIds, excludeUserId: assignedByUserId })
}

// --- Messages ------------------------------------------------------------

// Inbound SMS reply from a customer. (Inbound EMAIL is intentionally not pushed
// here — the owner's phone already gets Gmail's own notification, so a second
// push would be redundant and noisy.)
export function notifyInboundSms(orgId: string, from: { name: string; preview: string }): Promise<void> {
  return sendPushToOrg(orgId, {
    title: `Reply from ${from.name}`,
    body: from.preview.slice(0, 140),
    url: '/inbox',
    tag: 'fieldcrm-sms',
  }, { roles: OFFICE_ROLES })
}
