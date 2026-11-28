import type { SupabaseClient } from '@supabase/supabase-js'
import type { ServiceAddress } from '@/lib/address'
import type { ServiceAddressInput } from '@/lib/validation/address'

export interface AddressSelectionInput {
  property_id?: string | null
  service_address?: ServiceAddressInput | null
  save_new?: boolean
}

// Server-side resolution of a document's address selection. An empty/absent
// service address falls back to the client's default (returns null). When
// save_new is set and there's no existing property_id, a saved property is
// created under the client and linked. Returns the columns to store on the doc.
// Throws on a property-insert failure so the caller can surface it.
export async function resolveDocumentAddress(
  supabase: SupabaseClient,
  orgId: string,
  contactId: string,
  sel: AddressSelectionInput | undefined,
): Promise<{ property_id: string | null; service_address: ServiceAddress | null }> {
  if (!sel) return { property_id: null, service_address: null }
  const service: ServiceAddress | null =
    sel.service_address && sel.service_address.line1?.trim() ? sel.service_address : null
  let propertyId = sel.property_id ?? null

  if (service && sel.save_new && !propertyId) {
    const { data, error } = await supabase.from('properties').insert({
      org_id: orgId,
      contact_id: contactId,
      label: service.label || 'Other',
      address_line1: service.line1,
      address_line2: service.line2 || null,
      suburb: service.suburb,
      state: service.state,
      postcode: service.postcode,
    }).select('id').single()
    if (error) throw error
    propertyId = data?.id ?? null
  }

  return { property_id: propertyId, service_address: service }
}
