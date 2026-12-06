'use client'

import { useState } from 'react'
import { formatCurrencyExact, formatDate } from '@/lib/format'
import { CheckCircle, XCircle, Clock, AlertCircle, ChevronDown } from 'lucide-react'
import { QUOTE_TERMS, getScope, ADD_ONS } from '@/lib/scope-of-work'
import { resolveServiceAddress, type ServiceAddress } from '@/lib/address'

interface LineItem { id: string; description: string; quantity: number; unit_price: number; subtotal: number; tax_rate: number }
interface Quote {
  id: string; quote_number: string; status: string; subtotal: number; tax: number; total: number
  valid_until: string | null; notes_client: string | null; line_items: LineItem[]
  clean_type?: string | null
  clean_frequency?: string | null
  service_address?: ServiceAddress | null
  deposit_type?: string; deposit_value?: number; deposit_amount?: number
  contacts: { first_name: string; last_name: string; email: string | null } | { first_name: string; last_name: string; email: string | null }[] | null
  properties: { label: string | null; address_line1: string | null; suburb: string | null; state: string | null; postcode: string | null } | null | unknown[]
}
interface Org { name: string; abn: string | null; email: string | null; phone: string | null; address: string | null; logo_url: string | null }
interface Props { quote: Quote; org: Org | null }

const C = {
  cream: '#F5F0EB', navy: '#2C3E50', sage: '#76A58F',
  fg: '#1C2A35', muted: '#74808B', border: 'rgba(44,62,80,0.09)',
  serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

const FREQ_LABELS: Record<string, string> = { oneoff: 'One-off', weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' }

// Explicit bullet rows that mirror the PDF (sage dot + text). Native <ul>
// markers are stripped by Tailwind's Preflight reset, so we draw the • ourselves.
function BulletList({ items }: { items: string[] }) {
  return (
    <div>
      {items.map((item, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
          <span style={{ color: C.sage, fontSize: 12, lineHeight: 1.6, flexShrink: 0 }}>•</span>
          <span style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, flex: 1 }}>{item}</span>
        </div>
      ))}
    </div>
  )
}

export function QuoteApproval({ quote, org }: Props) {
  const [status, setStatus] = useState(quote.status)
  const [loading, setLoading] = useState<'approve' | 'decline' | null>(null)
  const [acceptName, setAcceptName] = useState('')
  const [termsOpen, setTermsOpen] = useState(false)
  const [scopeOpen, setScopeOpen] = useState(true)
  const scope = getScope(quote.clean_type)

  const contact  = Array.isArray(quote.contacts) ? quote.contacts[0] : quote.contacts
  const property = Array.isArray(quote.properties)
    ? (quote.properties as { label: string | null; address_line1: string | null; suburb: string | null; state: string | null; postcode: string | null }[])[0]
    : quote.properties as { label: string | null; address_line1: string | null; suburb: string | null; state: string | null; postcode: string | null } | null
  // Prefer the per-quote address snapshot; fall back to the linked property.
  const serviceAddr = resolveServiceAddress(quote.service_address, property)
  const isExpired  = quote.valid_until && new Date(quote.valid_until) < new Date()
  const isTerminal = ['approved', 'declined', 'converted'].includes(status)

  async function respond(action: 'approve' | 'decline') {
    setLoading(action)
    const res = await fetch(`/api/quote-approval/${quote.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, name: action === 'approve' ? acceptName.trim() : undefined }),
    })
    if (res.ok) setStatus(action === 'approve' ? 'approved' : 'declined')
    setLoading(null)
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: C.cream, padding: '48px 16px' }}>
      <div style={{ maxWidth: 680, margin: '0 auto' }} className="space-y-6">
        <div style={{ textAlign: 'center' }}>
          {org?.logo_url && <img src={org.logo_url} alt={org.name} style={{ height: 56, width: 'auto', margin: '0 auto 12px' }} />}
          <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 28, fontWeight: 300 }}>{org?.name}</p>
          {org?.abn && <p style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>ABN {org.abn}</p>}
          {org?.email && <p style={{ color: C.muted, fontSize: 12 }}>{org.email}</p>}
          {org?.phone && <p style={{ color: C.muted, fontSize: 12 }}>{org.phone}</p>}
          {/* Trust strip — light social proof to nudge acceptance. */}
          <div style={{ display: 'inline-flex', flexWrap: 'wrap', justifyContent: 'center', gap: 14, marginTop: 14, color: '#5d8c76', fontSize: 11, letterSpacing: '0.02em' }}>
            <span>★★★★★ 5.0 on Google</span>
            <span style={{ color: C.border }}>·</span>
            <span>Fully insured</span>
            <span style={{ color: C.border }}>·</span>
            <span>Local &amp; trusted</span>
          </div>
        </div>

        {status === 'approved' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', backgroundColor: 'rgba(118,165,143,0.1)', border: `1px solid rgba(118,165,143,0.3)` }}>
            <CheckCircle style={{ width: 16, height: 16, color: C.sage, flexShrink: 0 }} />
            <p style={{ color: '#5d8c76', fontSize: 13 }}>Quote accepted — thank you. We&rsquo;ll be in touch within 2 business days to arrange your service. A confirmation email is on its way.</p>
          </div>
        )}
        {status === 'declined' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', backgroundColor: 'rgba(220,38,38,0.06)', border: `1px solid rgba(220,38,38,0.2)` }}>
            <XCircle style={{ width: 16, height: 16, color: '#dc2626', flexShrink: 0 }} />
            <p style={{ color: '#dc2626', fontSize: 13 }}>Quote declined. Please contact us if you&apos;d like to discuss further.</p>
          </div>
        )}
        {status === 'converted' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', backgroundColor: 'rgba(118,165,143,0.1)', border: `1px solid rgba(118,165,143,0.3)` }}>
            <CheckCircle style={{ width: 16, height: 16, color: C.sage, flexShrink: 0 }} />
            <p style={{ color: '#5d8c76', fontSize: 13 }}>Quote approved and job scheduled.</p>
          </div>
        )}
        {isExpired && !isTerminal && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', backgroundColor: 'rgba(245,158,11,0.07)', border: `1px solid rgba(245,158,11,0.25)` }}>
            <AlertCircle style={{ width: 16, height: 16, color: '#b45309', flexShrink: 0 }} />
            <p style={{ color: '#b45309', fontSize: 13 }}>This quote expired on {formatDate(quote.valid_until!)}. Contact us to get a fresh quote.</p>
          </div>
        )}

        <div style={{ backgroundColor: '#fff', border: `1px solid ${C.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px', borderBottom: `1px solid ${C.border}` }}>
            <div>
              <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 4 }}>Quote</p>
              <p style={{ fontFamily: C.serif, color: C.navy, fontSize: 24, fontWeight: 300 }}>{quote.quote_number}</p>
            </div>
            {(quote.valid_until || (quote.clean_frequency && quote.clean_frequency !== 'oneoff')) && (
              <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: 10 }}>
                {quote.valid_until && (
                  <div>
                    <p style={{ color: C.muted, fontSize: 10, display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'flex-end', marginBottom: 4 }}>
                      <Clock style={{ width: 11, height: 11 }} />Valid until
                    </p>
                    <p style={{ fontSize: 12, fontWeight: 500, color: isExpired ? '#dc2626' : C.navy }}>{formatDate(quote.valid_until)}</p>
                  </div>
                )}
                {quote.clean_frequency && quote.clean_frequency !== 'oneoff' && (
                  <div>
                    <p style={{ color: C.muted, fontSize: 10, marginBottom: 4 }}>Frequency</p>
                    <p style={{ fontSize: 12, fontWeight: 500, color: C.sage }}>{FREQ_LABELS[quote.clean_frequency] ?? quote.clean_frequency}</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {(contact || serviceAddr) && (
            <div style={{ gap: 24, padding: '20px 24px', borderBottom: `1px solid ${C.border}` }} className="grid grid-cols-1 sm:grid-cols-2">
              {contact && (
                <div>
                  <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Prepared for</p>
                  <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{contact.first_name} {contact.last_name}</p>
                  {contact.email && <p style={{ color: C.muted, fontSize: 12 }}>{contact.email}</p>}
                </div>
              )}
              {serviceAddr && (
                <div>
                  <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Service address</p>
                  {serviceAddr.label && <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>{serviceAddr.label}</p>}
                  {serviceAddr.lines.map((l, i) => <p key={i} style={{ color: i === 0 && !serviceAddr.label ? C.navy : C.muted, fontSize: i === 0 && !serviceAddr.label ? 13 : 12, fontWeight: i === 0 && !serviceAddr.label ? 500 : 400 }}>{l}</p>)}
                </div>
              )}
            </div>
          )}

          <div style={{ padding: '20px 24px', borderBottom: `1px solid ${C.border}` }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 8, borderBottom: `1px solid ${C.border}`, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', color: C.muted }}>
              <span>Description</span><span>Amount</span>
            </div>
            {(quote.line_items ?? []).map((item, i) => (
              <div key={item.id ?? i} style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16, padding: '12px 0', borderBottom: `1px solid ${C.border}` }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ color: C.fg, fontSize: 13, lineHeight: 1.45 }}>{item.description}</p>
                  <p style={{ color: C.muted, fontSize: 11, marginTop: 3 }}>
                    {item.quantity} × {formatCurrencyExact(item.unit_price)}
                  </p>
                </div>
                <p style={{ color: C.navy, fontSize: 13, fontWeight: 500, whiteSpace: 'nowrap' }}>{formatCurrencyExact(item.subtotal)}</p>
              </div>
            ))}
          </div>

          <div style={{ padding: '16px 24px', borderBottom: `1px solid ${C.border}` }}>
            <div style={{ marginLeft: 'auto', width: '100%', maxWidth: 224 }} className="space-y-2">
              {/* GST only shown when actually charged — see invoice-pdf.tsx */}
              {[['Subtotal', formatCurrencyExact(quote.subtotal)], ...(quote.tax > 0 ? [['GST (10%)', formatCurrencyExact(quote.tax)]] : [])].map(([l, v]) => (
                <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.muted }}><span>{l}</span><span>{v}</span></div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 10 }}>
                <span style={{ color: C.navy, fontSize: 14, fontWeight: 600 }}>Total</span>
                <span style={{ fontFamily: C.serif, color: C.navy, fontSize: 18 }}>{formatCurrencyExact(quote.total)}</span>
              </div>
              {quote.deposit_type !== 'none' && (quote.deposit_amount ?? 0) > 0 && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: `1px solid ${C.border}`, paddingTop: 10, fontSize: 12, color: '#b45309', fontWeight: 500 }}>
                    <span>Deposit required{quote.deposit_type === 'percentage' && <span style={{ color: C.muted, fontWeight: 400 }}> ({quote.deposit_value}%)</span>}</span>
                    <span>{formatCurrencyExact(quote.deposit_amount ?? 0)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: C.muted }}>
                    <span>Balance on completion</span><span>{formatCurrencyExact(quote.total - (quote.deposit_amount ?? 0))}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {quote.notes_client && (
            <div style={{ padding: '16px 24px', borderBottom: `1px solid ${C.border}` }}>
              <p style={{ color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 8 }}>Notes</p>
              <p style={{ color: '#4A5A65', fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{quote.notes_client}</p>
            </div>
          )}

          {/* Scope of Work — same content as the quote PDF, driven by the
              quote's clean type. Expanded by default (unlike Terms &
              Conditions below) since this is what the customer is actually
              buying, not legal boilerplate. */}
          {scope && (
            <div style={{ borderBottom: `1px solid ${C.border}` }}>
              <button
                type="button"
                onClick={() => setScopeOpen((o) => !o)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <span style={{ color: C.navy, fontSize: 12, fontWeight: 500, letterSpacing: '0.04em' }}>Scope of Work — {scope.title}</span>
                <ChevronDown style={{ width: 14, height: 14, color: C.muted, transform: scopeOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
              </button>
              {scopeOpen && (
                <div style={{ padding: '0 24px 20px' }}>
                  <p style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, marginBottom: 10 }}>{scope.intro}</p>
                  <p style={{ color: C.navy, fontSize: 11, fontWeight: 600, marginBottom: 6 }}>Includes:</p>
                  <BulletList items={scope.includes} />
                  {scope.footnote && (
                    <p style={{ color: '#4A5A65', fontSize: 11, lineHeight: 1.6, marginTop: 10, fontStyle: 'italic' }}>{scope.footnote}</p>
                  )}
                  <p style={{ color: C.navy, fontSize: 11, fontWeight: 600, marginTop: 16, marginBottom: 6 }}>Optional Add-ons (available on request):</p>
                  <BulletList items={ADD_ONS} />
                </div>
              )}
            </div>
          )}

          <div style={{ borderBottom: `1px solid ${C.border}` }}>
            <button
              type="button"
              onClick={() => setTermsOpen((o) => !o)}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 24px', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              <span style={{ color: C.navy, fontSize: 12, fontWeight: 500, letterSpacing: '0.04em' }}>Terms &amp; Conditions</span>
              <ChevronDown style={{ width: 14, height: 14, color: C.muted, transform: termsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
            </button>
            {termsOpen && (
              <div style={{ padding: '0 24px 20px' }} className="space-y-4">
                {QUOTE_TERMS.map((section) => (
                  <div key={section.heading}>
                    <p style={{ color: C.navy, fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{section.heading}</p>
                    {section.blocks.map((block, bi) =>
                      'text' in block ? (
                        <p key={bi} style={{ color: '#4A5A65', fontSize: 12, lineHeight: 1.6, marginBottom: 6 }}>{block.text}</p>
                      ) : (
                        <div key={bi} style={{ marginBottom: 6 }}>
                          <BulletList items={block.bullets} />
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!isTerminal && !isExpired && (
            <div style={{ padding: '20px 24px' }}>
              <label style={{ display: 'block', color: C.muted, fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase', marginBottom: 6 }}>Your name</label>
              <input value={acceptName} onChange={e => setAcceptName(e.target.value)} placeholder="Enter your full name to accept"
                style={{ width: '100%', border: `1px solid ${C.border}`, borderRadius: 0, padding: '10px 12px', fontSize: 14, color: C.fg, outline: 'none', marginBottom: 12 }} />
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => respond('approve')} disabled={loading !== null || !acceptName.trim()}
                  title={!acceptName.trim() ? 'Enter your name to accept' : undefined}
                  style={{ flex: 1, padding: '12px', fontSize: 11, letterSpacing: '0.08em', backgroundColor: C.sage, color: '#fff', border: 'none', cursor: loading || !acceptName.trim() ? 'default' : 'pointer', opacity: loading || !acceptName.trim() ? 0.5 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                  className="uppercase">
                  <CheckCircle style={{ width: 14, height: 14 }} />
                  {loading === 'approve' ? 'Approving…' : 'Approve quote'}
                </button>
                <button onClick={() => respond('decline')} disabled={loading !== null}
                  style={{ flex: 1, padding: '12px', fontSize: 11, letterSpacing: '0.08em', border: `1px solid rgba(220,38,38,0.3)`, color: '#dc2626', background: '#fff', cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.6 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
                  className="uppercase hover:opacity-70 transition-opacity">
                  <XCircle style={{ width: 14, height: 14 }} />
                  {loading === 'decline' ? 'Declining…' : 'Decline'}
                </button>
              </div>
              <p style={{ color: C.muted, fontSize: 11, marginTop: 10, textAlign: 'center' }}>
                By approving, you accept this quote and its terms &amp; conditions.
              </p>
            </div>
          )}
        </div>

        <p style={{ textAlign: 'center', color: C.muted, fontSize: 11 }}>
          Questions? Contact us at {org?.email ?? org?.phone ?? 'info@example.com'}
        </p>
      </div>
    </div>
  )
}
