import { z } from 'zod'
import { zAuState, zPostcode, zUuid } from './common'

// A per-document service/billing address snapshot (see src/lib/address.ts).
// line1/suburb/state/postcode are required for a usable AU address; label +
// line2 are optional. Trims and drops empty optionals to null.
export const zServiceAddress = z.object({
  label: z.string().trim().max(60).optional().nullable().transform(v => v || null),
  line1: z.string().trim().min(1, 'Enter a street address').max(200),
  line2: z.string().trim().max(200).optional().nullable().transform(v => v || null),
  suburb: z.string().trim().min(1, 'Enter a suburb').max(100),
  state: zAuState,
  postcode: zPostcode,
})

export type ServiceAddressInput = z.infer<typeof zServiceAddress>

// The address selection carried on a create/update body for a quote or invoice.
// Callers omit the whole object to leave the address as the client default.
export const zServiceAddressSelection = z.object({
  property_id: zUuid.nullable().optional(),
  service_address: zServiceAddress.nullable().optional(),
  save_new: z.boolean().optional().default(false),
})

// Body schema for POST /api/properties (create a saved address for a client).
export const zPropertyCreate = zServiceAddress.extend({
  contact_id: zUuid,
})
