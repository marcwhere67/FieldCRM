import { z } from 'zod'
import { zLineItems } from './common'
import { zBoolish } from './common'

/**
 * A client's saved billing defaults (SPEC §10 A).
 *
 * Deliberately a SAVED default rather than a guess from the client's last
 * invoice: a one-off job must never silently reappear priced as the standing
 * arrangement. Read at invoice creation only — saving these never reaches back
 * into an invoice that already exists.
 */
export const billingDefaultsSchema = z.object({
  is_tac_default: zBoolish.optional().default(false),
  // The same line shape the editor and invoices use, so the defaults drop
  // straight into the grid with no translation layer to drift.
  lines: zLineItems.optional().default([]),
})

export type BillingDefaults = z.infer<typeof billingDefaultsSchema>
