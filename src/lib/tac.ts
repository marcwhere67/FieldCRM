// Shared TAC helpers used by the PDF route, the send route and the invoice UI
// (SPEC.md §9). Kept out of validation/tac.ts so that module stays pure schema.
import type { TacSnapshot } from '@/types/database'

export interface TacClientBlock {
  name: string
  address: string | null
  claim_number: string | null
  date_of_birth: string | null
  date_of_accident: string | null
}

interface ContactLike {
  first_name?: string | null
  last_name?: string | null
  address_line1?: string | null
  address_line2?: string | null
  suburb?: string | null
  state?: string | null
  postcode?: string | null
  tac_claim_number?: string | null
  date_of_birth?: string | null
  tac_date_of_accident?: string | null
}

export function formatContactAddress(c: ContactLike | null | undefined): string | null {
  if (!c) return null
  const street = [c.address_line1, c.address_line2].filter(Boolean).join(', ')
  const locality = [c.suburb, c.state, c.postcode].filter(Boolean).join(' ')
  const full = [street, locality].filter(Boolean).join(', ')
  return full || null
}

export function contactName(c: ContactLike | null | undefined): string {
  return [c?.first_name, c?.last_name].filter(Boolean).join(' ').trim()
}

/**
 * The client block to print. A sent invoice uses its frozen snapshot, so
 * editing the contact afterwards can never change a document already with the
 * TAC; a draft falls back to the contact's live details.
 */
export function resolveTacClient(
  snapshot: TacSnapshot | null | undefined,
  contact: ContactLike | null | undefined,
): TacClientBlock {
  if (snapshot) {
    return {
      name: snapshot.client_name,
      address: snapshot.client_address,
      claim_number: snapshot.claim_number,
      date_of_birth: snapshot.date_of_birth,
      date_of_accident: snapshot.date_of_accident,
    }
  }
  return {
    name: contactName(contact),
    address: formatContactAddress(contact),
    claim_number: contact?.tac_claim_number ?? null,
    date_of_birth: contact?.date_of_birth ?? null,
    date_of_accident: contact?.tac_date_of_accident ?? null,
  }
}

/** The snapshot to freeze onto an invoice at send time. */
export function buildTacSnapshot(contact: ContactLike | null | undefined): TacSnapshot {
  return {
    client_name: contactName(contact),
    client_address: formatContactAddress(contact),
    claim_number: contact?.tac_claim_number ?? null,
    date_of_birth: contact?.date_of_birth ?? null,
    date_of_accident: contact?.tac_date_of_accident ?? null,
  }
}
