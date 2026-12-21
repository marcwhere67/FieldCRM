import type { SupabaseClient } from '@supabase/supabase-js'
import type { LineItem } from '@/types/database'

/**
 * A client's saved billing defaults (SPEC §10 A), read server-side.
 *
 * Every path that creates an invoice for a client goes through here — the
 * new-invoice modal, job → invoice conversion, and complete-and-invoice — so
 * that a TAC client's invoice is flagged `is_tac` wherever it is born. That
 * flag is what routes the invoice to the insurer instead of to the injured
 * client (SPEC §9), so missing it on one path is not a cosmetic difference.
 */
export interface ContactBillingDefaults {
  is_tac_default: boolean
  lines: LineItem[]
}

const NONE: ContactBillingDefaults = { is_tac_default: false, lines: [] }

export async function loadBillingDefaults(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string | null | undefined,
): Promise<ContactBillingDefaults> {
  if (!contactId) return NONE

  const { data } = await supabase
    .from('contact_billing_defaults')
    .select('is_tac_default, lines')
    .eq('contact_id', contactId)
    .eq('org_id', orgId)
    .maybeSingle()

  // No row is the normal state for most clients. A failed read is treated the
  // same way: a convenience must never block the invoice itself.
  if (!data) return NONE

  return {
    is_tac_default: !!data.is_tac_default,
    lines: Array.isArray(data.lines) ? (data.lines as LineItem[]) : [],
  }
}
