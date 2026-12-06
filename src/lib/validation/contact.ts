import { z } from 'zod'
import { zRequiredText, zNullableText, zEmail, zOptionalUuid, AU_STATES } from './common'
import { zAuPhoneOptional } from './phone'
import { tacClientFields } from './tac'

/**
 * Nullable email: missing / null / "" all mean "not set"; a present value must
 * be a real address. (`zEmail` itself is required-only, hence the wrapper.)
 */
export const zEmailOptional = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v == null || v.trim() === '') return null
    const parsed = zEmail.safeParse(v)
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid email address' })
      return z.NEVER
    }
    return parsed.data
  })

/** Nullable AU state — "" and null both normalise to null. */
export const zAuStateOptional = z
  .union([z.enum(AU_STATES), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null))

/** Nullable AU postcode — a present value must be 4 digits. */
export const zPostcodeOptional = z
  .union([z.string(), z.null()])
  .optional()
  .transform((v, ctx) => {
    if (v == null || v.trim() === '') return null
    const t = v.trim()
    if (!/^\d{4}$/.test(t)) {
      ctx.addIssue({ code: 'custom', message: 'Enter a 4-digit postcode' })
      return z.NEVER
    }
    return t
  })

export const CONTACT_STATUSES = ['lead', 'prospect', 'active', 'inactive', 'archived'] as const

/**
 * Editing an existing contact.
 *
 * `last_name` is NOT NULL in the schema, and both contacts-table.tsx and
 * contact-header.tsx index `last_name[0]` for the avatar initials — so a blank
 * value would break the contacts list. Required here rather than silently
 * coerced to null.
 */
export const contactUpdateSchema = z.object({
  first_name: zRequiredText(100),
  last_name: zRequiredText(100),
  email: zEmailOptional,
  // Per-document-type recipients (2026-12-06). Blank = use `email`.
  quote_email: zEmailOptional,
  invoice_email: zEmailOptional,
  cc_email: zNullableText(500),
  phone: zAuPhoneOptional,
  company_name: zNullableText(200),
  address_line1: zNullableText(200),
  suburb: zNullableText(100),
  state: zAuStateOptional,
  postcode: zPostcodeOptional,
  status: z.enum(CONTACT_STATUSES),
  source: zNullableText(50),
  assigned_to: zOptionalUuid,
  pipeline_stage_id: zOptionalUuid,
  notes: zNullableText(5000),
  // Insurer billing — TAC (SPEC §9). Entered once per client here rather than
  // retyped on every invoice; the invoice freezes a copy when it is sent.
  ...tacClientFields,
})

export type ContactUpdate = z.infer<typeof contactUpdateSchema>
