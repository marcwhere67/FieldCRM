// Which address a document actually goes to (2026-12-06).
//
// A contact has one `email`, plus optional per-document-type overrides. Builders
// typically want quotes with the site manager or estimator and invoices with
// accounts payable; everyone else leaves the overrides blank and keeps the
// single address they always had.
//
// Blank always falls back to `email`, so a contact with no overrides behaves
// exactly as before.

export interface RecipientFields {
  email?: string | null
  quote_email?: string | null
  invoice_email?: string | null
  cc_email?: string | null
}

export type DocumentKind = 'quote' | 'invoice'

function clean(v: string | null | undefined): string | null {
  const t = (v ?? '').trim()
  return t === '' ? null : t
}

/** The To: address for a document, or null when the contact has none at all. */
export function recipientFor(contact: RecipientFields | null | undefined, kind: DocumentKind): string | null {
  if (!contact) return null
  const override = kind === 'quote' ? clean(contact.quote_email) : clean(contact.invoice_email)
  return override ?? clean(contact.email)
}

/** The contact's standing CC list, merged with anything typed at send time. */
export function ccFor(contact: RecipientFields | null | undefined, typed?: string | null): string | undefined {
  const parts = [clean(contact?.cc_email), clean(typed)]
    .filter((p): p is string => p !== null)
    .flatMap(p => p.split(','))
    .map(p => p.trim().toLowerCase())
    .filter(Boolean)

  // De-duplicate, preserving order — the same address twice is a bounce risk
  // and looks careless to the recipient.
  const seen = new Set<string>()
  const unique = parts.filter(p => (seen.has(p) ? false : (seen.add(p), true)))
  return unique.length > 0 ? unique.join(', ') : undefined
}

/**
 * True when this document type goes somewhere other than the contact's main
 * address — used to say so on the review screen, so a send to accounts rather
 * than the person you deal with is never a surprise.
 */
export function usesOverride(contact: RecipientFields | null | undefined, kind: DocumentKind): boolean {
  const override = kind === 'quote' ? clean(contact?.quote_email) : clean(contact?.invoice_email)
  return override !== null && override !== clean(contact?.email)
}
