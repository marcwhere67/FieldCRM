// Third-party / insurer billing — TAC, Victoria (SPEC.md §9).
//
// A TAC invoice is a normal invoice with a different bill-to: the CLIENT stays
// `invoices.contact_id`, while TAC is the payer. TAC publishes a required-field
// list for provider invoices, and an invoice missing any of it gets rejected
// and re-keyed weeks later — so this module validates the full set BEFORE send,
// the same way tax-invoice.ts blocks a non-compliant tax invoice.
//
// The ordinary tax-invoice rules in tax-invoice.ts still apply on top of this;
// nothing here replaces them.
import { z } from 'zod'
import { zDateOnly, zMoneyInput, zShortText, zBoolish, zNumericLike } from './common'

/** TAC's own remittance address — a constant, never a contact row (SPEC §9). */
export const TAC_PAYER = {
  name: 'TAC',
  addressLines: ['GPO Box 2751', 'Melbourne VIC 3001'],
} as const

/**
 * Where TAC invoices are emailed. Validated as an address, and additionally
 * warned about below if it isn't a tac.vic.gov.au one — a TAC invoice carries
 * the client's claim number, DOB and home address, so a typo'd domain is a
 * disclosure, not a bounced email.
 */
export const TAC_EMAIL_DOMAIN = 'tac.vic.gov.au'

export function isTacDomain(email: string | null | undefined): boolean {
  if (!email) return false
  return email.trim().toLowerCase().endsWith(`@${TAC_EMAIL_DOMAIN}`)
}

/** Nullable TAC email — "" and null both mean "not set"; a value must parse. */
export const zTacEmailOptional = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v == null || v.trim() === '') return null
    const t = v.trim().toLowerCase()
    if (!z.email().safeParse(t).success) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid email address' })
      return z.NEVER
    }
    return t
  })

export const TAC_ITEM_UNITS = ['hours', 'qty'] as const
export const TAX_TREATMENTS = ['gst', 'gst_free', 'input_taxed'] as const

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** A past-or-today calendar date. Rejects typos that put a DOB in the future. */
function zPastDate(label: string) {
  return zDateOnly.refine((s) => s <= new Date().toISOString().slice(0, 10), {
    message: `${label} cannot be in the future`,
  })
}

const zPastDateNullable = (label: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v == null || v.trim() === '') return null
      const parsed = zPastDate(label).safeParse(v.trim())
      if (!parsed.success) {
        ctx.addIssue({ code: 'custom', message: parsed.error.issues[0].message })
        return z.NEVER
      }
      return parsed.data
    })

// ---------------------------------------------------------------------------
// Item library
// ---------------------------------------------------------------------------

/**
 * A row in the tenant's own TAC/MBS item library.
 *
 * `tax_treatment` defaults to gst_free: TAC health and care services are
 * typically GST-free, and the invoice still prints a $0.00 GST line because
 * TAC requires the field to be present.
 *
 * No format is imposed on `code`. TAC and MBS numbering differ and both change;
 * a regex here would reject valid codes and buy nothing.
 */
export const tacItemSchema = z.object({
  code: zShortText(50).pipe(z.string({ error: 'Enter the TAC or MBS item number' })),
  description: zShortText(500).pipe(z.string({ error: 'Enter a description of the service' })),
  rate: zMoneyInput,
  unit: z.enum(TAC_ITEM_UNITS, { error: 'Choose hours or quantity' }).default('hours'),
  tax_treatment: z.enum(TAX_TREATMENTS).default('gst_free'),
  active: zBoolish.default(true),
  notes: zShortText(2000).nullish(),
})

export const tacItemUpdateSchema = tacItemSchema.partial()

// ---------------------------------------------------------------------------
// Client claim details (stored on the contact)
// ---------------------------------------------------------------------------

/** The raw TAC client fields, so other schemas (contacts) can spread them in. */
export const tacClientFields = {
  tac_claim_number: zShortText(50).nullish(),
  date_of_birth: zPastDateNullable('Date of birth'),
  tac_date_of_accident: zPastDateNullable('Date of accident'),
}

export const tacClientDetailsSchema = z
  .object(tacClientFields)
  .refine(
    (v) =>
      !v.date_of_birth || !v.tac_date_of_accident || v.tac_date_of_accident >= v.date_of_birth,
    { message: 'Date of accident cannot be before the date of birth', path: ['tac_date_of_accident'] },
  )

// ---------------------------------------------------------------------------
// Invoice-level TAC fields
// ---------------------------------------------------------------------------

export const tacInvoiceFieldsSchema = z.object({
  is_tac: zBoolish.default(false),
  tac_purchase_order: zShortText(100).nullish(),
})

/**
 * Claim details frozen onto the invoice when it is sent, so editing the contact
 * later cannot retrospectively alter an invoice already submitted to TAC.
 */
export const tacSnapshotSchema = z.object({
  claim_number: z.string().nullable(),
  date_of_birth: z.string().nullable(),
  date_of_accident: z.string().nullable(),
  client_name: z.string(),
  client_address: z.string().nullable(),
})

export const tacLineSchema = z.object({
  tac_code: zShortText(50).optional(),
  duration_hours: zNumericLike.pipe(z.number().finite().min(0).max(24 * 31)).optional(),
  qty: zNumericLike.pipe(z.number().finite().min(0)).optional(),
  service_date: zDateOnly.optional(),
})

// ---------------------------------------------------------------------------
// Pre-send readiness check
// ---------------------------------------------------------------------------

export interface TacInvoiceInput {
  /** Org: provider identity and the bank account TAC pays by EFT. */
  providerName: string | null
  providerType: string | null
  businessName: string | null
  businessAbn: string | null
  businessAddress: string | null
  bankAccountName: string | null
  bankBsb: string | null
  bankAccountNumber: string | null
  /** Client (the injured person) — NOT the payer. */
  clientName: string | null
  clientAddress: string | null
  clientClaimNumber: string | null
  clientDateOfBirth: string | null
  clientDateOfAccident: string | null
  /** Invoice lines; each TAC line needs an item number, a date and a duration/qty. */
  lineItems: unknown
  issueDate: string | null
}

export interface TacInvoiceResult {
  /** No blocking issues — safe to send to TAC. */
  ready: boolean
  /** Must be fixed before sending; TAC would reject the invoice. */
  blockingIssues: string[]
  /** Worth fixing, but TAC will still accept the invoice. */
  warnings: string[]
}

function missing(v: string | null | undefined): boolean {
  return v == null || String(v).trim() === ''
}

interface TacLineShape {
  description?: unknown
  tac_code?: unknown
  duration_hours?: unknown
  qty?: unknown
  service_date?: unknown
}

/**
 * Validates a TAC invoice against TAC's published required-field list.
 *
 * Claim number and date of accident are alternatives, not both required: TAC
 * asks for the date of accident only when the claim number is unknown.
 */
export function validateTacInvoice(input: TacInvoiceInput): TacInvoiceResult {
  const blockingIssues: string[] = []
  const warnings: string[] = []

  // Provider details
  if (missing(input.providerName) && missing(input.businessName)) {
    blockingIssues.push('Provider name is required — set it in Settings')
  }
  if (missing(input.providerType)) {
    blockingIssues.push('Provider type is required — set it in Settings')
  }

  // Business details
  if (missing(input.businessAbn)) blockingIssues.push('Your ABN is required on a TAC invoice')
  if (missing(input.businessAddress)) blockingIssues.push('Your billing address is required')
  if (missing(input.issueDate)) blockingIssues.push('Invoice date is required')

  // Client details
  if (missing(input.clientName)) blockingIssues.push('Client name is required')
  // TAC's published list asks for the client's date of birth, but it is not
  // worth blocking a send over: the claim number identifies the client, and a
  // missing DOB is at worst a query from TAC rather than a rejection.
  // Warned, not blocked, by decision 2026-12-06.
  if (missing(input.clientDateOfBirth)) {
    warnings.push('No client date of birth — TAC asks for it, so they may query this invoice')
  }
  if (missing(input.clientAddress)) blockingIssues.push('Client address is required')
  if (missing(input.clientClaimNumber)) {
    if (missing(input.clientDateOfAccident)) {
      blockingIssues.push(
        'Client TAC claim number is required — or the date of accident if the claim number is unknown',
      )
    } else {
      warnings.push('No claim number — sending with the date of accident instead, which TAC allows')
    }
  }

  // Bank details — TAC pays by EFT
  if (missing(input.bankAccountName) || missing(input.bankBsb) || missing(input.bankAccountNumber)) {
    blockingIssues.push('Bank account name, BSB and account number are required — TAC pays by EFT')
  }

  // Service lines
  const lines: TacLineShape[] = Array.isArray(input.lineItems) ? input.lineItems : []
  if (lines.length === 0) {
    blockingIssues.push('Add at least one service line')
  }
  lines.forEach((li, i) => {
    const n = i + 1
    if (missing(li?.tac_code as string)) {
      blockingIssues.push(`Line ${n}: TAC or MBS item number is required`)
    }
    if (missing(li?.description as string)) {
      blockingIssues.push(`Line ${n}: description of service is required`)
    }
    const hours = Number(li?.duration_hours)
    const qty = Number(li?.qty)
    const hasHours = Number.isFinite(hours) && hours > 0
    const hasQty = Number.isFinite(qty) && qty > 0
    if (!hasHours && !hasQty) {
      blockingIssues.push(`Line ${n}: enter a duration in hours or a quantity`)
    }
    if (missing(li?.service_date as string)) {
      blockingIssues.push(`Line ${n}: date of service is required`)
    }
  })

  return { ready: blockingIssues.length === 0, blockingIssues, warnings }
}
