// Per-document service/billing address.
//
// Quotes and invoices can carry a `service_address` jsonb snapshot that
// overrides the client's default (contact) address for that one document —
// used when a client has multiple properties or wants a one-off address.
// The snapshot is denormalised on purpose: a sent quote/invoice must not
// silently change if the underlying property or contact is edited later.
//
// `property_id` links to a saved `properties` row when the chosen address
// came from (or was saved as) one — it's metadata for linkage (e.g. carrying
// the property onto a job). Display always reads the snapshot, falling back to
// the contact's own address.

export interface ServiceAddress {
  label?: string | null
  line1: string
  line2?: string | null
  suburb: string
  state: string
  postcode: string
}

// The address columns as they live on a contact row (or anything shaped like one).
export interface AddressParts {
  address_line1?: string | null
  address_line2?: string | null
  suburb?: string | null
  state?: string | null
  postcode?: string | null
}

// What the <AddressPicker> emits and what callers persist onto a document.
export interface ServiceAddressSelection {
  property_id: string | null
  service_address: ServiceAddress | null
  // When true, the one-off address should also be saved to the client's
  // properties for reuse. Only meaningful when service_address is a one-off.
  save_new: boolean
}

function cityLine(suburb?: string | null, state?: string | null, postcode?: string | null): string {
  return [suburb, state, postcode].map(s => (s ?? '').trim()).filter(Boolean).join(' ')
}

// Resolve the address to display on a document. Prefers the per-document
// snapshot; falls back to the contact's own address. Returns null when neither
// has a usable street address.
export function resolveServiceAddress(
  serviceAddress: ServiceAddress | null | undefined,
  fallback?: AddressParts | null,
): { label: string | null; lines: string[] } | null {
  if (serviceAddress && serviceAddress.line1?.trim()) {
    const lines = [
      serviceAddress.line1.trim(),
      (serviceAddress.line2 ?? '').trim(),
      cityLine(serviceAddress.suburb, serviceAddress.state, serviceAddress.postcode),
    ].filter(Boolean)
    return { label: serviceAddress.label?.trim() || null, lines }
  }
  if (fallback && fallback.address_line1?.trim()) {
    const lines = [
      fallback.address_line1.trim(),
      (fallback.address_line2 ?? '').trim(),
      cityLine(fallback.suburb, fallback.state, fallback.postcode),
    ].filter(Boolean)
    return { label: null, lines }
  }
  return null
}

// Convenience: the resolved address as newline-joined text (for PDFs), or ''.
export function serviceAddressText(
  serviceAddress: ServiceAddress | null | undefined,
  fallback?: AddressParts | null,
): string {
  const resolved = resolveServiceAddress(serviceAddress, fallback)
  if (!resolved) return ''
  return [resolved.label, ...resolved.lines].filter(Boolean).join('\n')
}

// Turn a saved property row into a ServiceAddress snapshot.
export function propertyToServiceAddress(p: {
  label?: string | null
  address_line1: string
  address_line2?: string | null
  suburb: string
  state: string
  postcode: string
}): ServiceAddress {
  return {
    label: p.label ?? null,
    line1: p.address_line1,
    line2: p.address_line2 ?? null,
    suburb: p.suburb,
    state: p.state,
    postcode: p.postcode,
  }
}

// True when two snapshots describe the same address (ignores label + case/space).
export function sameServiceAddress(a: ServiceAddress | null, b: ServiceAddress | null): boolean {
  if (!a || !b) return a === b
  const norm = (s?: string | null) => (s ?? '').trim().toLowerCase()
  return norm(a.line1) === norm(b.line1)
    && norm(a.line2) === norm(b.line2)
    && norm(a.suburb) === norm(b.suburb)
    && norm(a.state) === norm(b.state)
    && norm(a.postcode) === norm(b.postcode)
}

/**
 * One-line site label for a document in a list (2026-12-06). With a builder,
 * every document shares the same company name — the site is the only thing
 * that tells them apart. Returns null when the document uses the client's own
 * address, so an ordinary client's list is unchanged.
 */
export function documentSiteLine(
  serviceAddress: ServiceAddress | null | undefined,
): string | null {
  if (!serviceAddress?.line1?.trim()) return null
  const label = serviceAddress.label?.trim()
  const line = [serviceAddress.line1.trim(), (serviceAddress.suburb ?? '').trim()]
    .filter(Boolean)
    .join(', ')
  return label ? `${label} — ${line}` : line
}
