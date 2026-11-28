import { z } from 'zod'
import { zUuid, zDateOnly, zPositiveMoneyInput, zNullableText, zBoolish } from './common'

/**
 * Logging an ad-hoc turnover clean (Airbnb).
 *
 * The clean has already happened, so this records it after the fact rather
 * than scheduling it: a completed job on `service_date` at the client's flat
 * `rate`, which is then invoiced automatically when `invoice_now` is set.
 *
 * `rate` is a positive money value — a $0 turnover is almost certainly a typo,
 * and it would otherwise generate a $0 invoice and email it to the client.
 */
export const logCleanSchema = z.object({
  contact_id: zUuid,
  service_date: zDateOnly,
  rate: zPositiveMoneyInput,
  description: zNullableText(200),
  invoice_now: zBoolish.optional().default(true),
  // Remember both the rate and the line description on the contact so the next
  // turnover for this client pre-fills the exact same billing line.
  remember_rate: zBoolish.optional().default(true),
})

export type LogClean = z.infer<typeof logCleanSchema>

export const DEFAULT_TURNOVER_DESCRIPTION = 'Airbnb turnover clean'
