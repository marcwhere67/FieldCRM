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

/**
 * The lines as they should be REMEMBERED for next time (SPEC §10 A).
 *
 * What is kept is the shape of the work — the wording, the rate, the hours,
 * the TAC item number. What is dropped is anything true only of this one
 * invoice: the service date, and any line with no text, which would pre-fill a
 * blank row. Subtotals are dropped too; they are derived wherever they are
 * read, so storing one only creates something that can go stale.
 */
export interface RememberableLine {
  item?: string
  description?: string
  quantity?: number
  unit_price?: number
  tax_rate?: number
  tac_code?: string
  tac_unit?: 'hours' | 'qty'
  duration_hours?: number
}

export function defaultsFromLines(lines: RememberableLine[]): LineItem[] {
  return lines
    .filter(l => (l.item ?? '').trim() !== '' || (l.description ?? '').trim() !== '')
    .map(l => {
      const kept: LineItem = {
        item: l.item,
        description: l.description ?? '',
        quantity: Number(l.quantity ?? 0),
        unit_price: Number(l.unit_price ?? 0),
        tax_rate: Number(l.tax_rate ?? 0),
        subtotal: 0,
      }
      if (l.tac_code) kept.tac_code = l.tac_code
      if (l.tac_unit) kept.tac_unit = l.tac_unit
      if (l.duration_hours != null) kept.duration_hours = Number(l.duration_hours)
      return kept
    })
}

/**
 * Remember an invoice's lines as this client's defaults, so the next invoice
 * starts from what was actually billed rather than from whatever was seeded
 * once. Mirrors how logging a clean already remembers the rate and wording.
 *
 * `is_tac_default` is deliberately NOT written here. Who pays is a standing
 * fact about the client, set on their record; one privately-paid job must not
 * silently redirect every future invoice away from the insurer, and one TAC
 * job must not redirect them to it. A client with no row yet is the single
 * exception — there is no standing answer to preserve, so the invoice's own
 * bill-to seeds it.
 *
 * Best-effort throughout: the invoice is already saved, and a convenience must
 * never turn into an error the user sees.
 */
export async function rememberBillingDefaults(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string,
  lines: RememberableLine[],
  isTac: boolean,
): Promise<void> {
  const kept = defaultsFromLines(lines)
  if (kept.length === 0) return

  try {
    const { data: existing } = await supabase
      .from('contact_billing_defaults')
      .select('id, is_tac_default')
      .eq('contact_id', contactId)
      .eq('org_id', orgId)
      .maybeSingle()

    await supabase
      .from('contact_billing_defaults')
      .upsert({
        org_id: orgId,
        contact_id: contactId,
        lines: kept,
        is_tac_default: existing ? existing.is_tac_default : isTac,
      }, { onConflict: 'contact_id' })
  } catch {
    /* the invoice is saved; remembering it is a convenience */
  }
}
