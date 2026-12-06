'use client'

import { useEffect, useRef, useState } from 'react'
import { Loader2, Mail, AlertTriangle, ExternalLink } from 'lucide-react'

const C = {
  navy: '#2C3E50', sage: '#76A58F', fg: '#1C2A35', muted: '#74808B',
  border: 'rgba(44,62,80,0.09)', serif: "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)",
}

export interface EmailDraft {
  to?: string
  subject: string
  message: string
  /** Insurer billing (SPEC §9) — set by the TAC send draft. */
  isTac?: boolean
  /** Who the recipient actually is, shown next to the address. */
  recipientLabel?: string
  /** Shown in red above the form when the address looks wrong or is unset. */
  addressWarning?: string
  /** TAC required-field problems that will block the send. */
  blockingIssues?: string[]
  /** The contact's standing CC list, always added on top of anything typed. */
  standingCc?: string
}

interface PreviewResponse {
  html: string
  blockingIssues?: string[]
}

// Reusable "Review & send" modal. Prefilled with the default draft; the caller
// sends whatever subject/message the user lands on. The branded shell (logo,
// quote summary / approve buttons, sign-off) is added automatically server-side
// and is intentionally not editable here.
//
// `previewUrl` + `pdfUrl` are optional: when supplied (single-document quote/
// invoice sends), the modal shows a live "what the client will actually see"
// preview — the real branded email HTML and the attached PDF, in tabs, so a
// mistake in either can be caught before sending rather than after. Callers
// that send a batch of documents (no single PDF to show) simply omit these
// props and get the original subject/message-only editor.
export function SendEmailModal({
  draft, sending, onSend, onClose, previewUrl, pdfUrl, documentLabel = 'document',
}: {
  draft: EmailDraft
  sending: boolean
  onSend: (subject: string, message: string, cc: string) => void
  onClose: () => void
  previewUrl?: string
  pdfUrl?: string
  /** e.g. "quote" / "invoice" — used in the blocking-issue message. */
  documentLabel?: string
}) {
  const [subject, setSubject] = useState(draft.subject)
  const [message, setMessage] = useState(draft.message)
  const [cc, setCc] = useState('')
  const [tab, setTab] = useState<'email' | 'pdf'>('email')

  const [emailHtml, setEmailHtml] = useState<string | null>(null)
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailError, setEmailError] = useState<string | null>(null)
  const [blockingIssues, setBlockingIssues] = useState<string[]>([])

  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null)
  const [pdfLoading, setPdfLoading] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Live email preview — refetches (debounced) whenever subject/message change,
  // so edits made while reviewing are reflected before the user hits Send.
  useEffect(() => {
    if (!previewUrl) return
    const controller = new AbortController()
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setEmailLoading(true)
      setEmailError(null)
      try {
        const res = await fetch(previewUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ subject, message }),
          signal: controller.signal,
        })
        const data = await res.json()
        if (!res.ok) { setEmailError(data.error ?? 'Could not load the preview'); return }
        const preview = data as PreviewResponse
        setEmailHtml(preview.html)
        setBlockingIssues(preview.blockingIssues ?? [])
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setEmailError('Could not load the preview')
      } finally {
        setEmailLoading(false)
      }
    }, 400)
    return () => {
      controller.abort()
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [previewUrl, subject, message])

  // PDF preview — fetched once (doesn't depend on subject/message). The fetch
  // is kicked off from a timer (not the effect body directly) so the loading
  // state update isn't a synchronous setState-in-effect.
  useEffect(() => {
    if (!pdfUrl) return
    let cancelled = false
    let objectUrl: string | null = null
    const timer = setTimeout(() => {
      setPdfLoading(true)
      setPdfError(null)
      fetch(pdfUrl)
        .then(async res => {
          if (!res.ok) throw new Error('Could not load the PDF')
          const blob = await res.blob()
          if (cancelled) return
          objectUrl = URL.createObjectURL(blob)
          setPdfBlobUrl(objectUrl)
        })
        .catch(() => { if (!cancelled) setPdfError('Could not load the PDF preview') })
        .finally(() => { if (!cancelled) setPdfLoading(false) })
    }, 0)
    return () => {
      cancelled = true
      clearTimeout(timer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [pdfUrl])

  const showPreview = Boolean(previewUrl || pdfUrl)

  const inp = {
    backgroundColor: '#fff', border: `1px solid rgba(44,62,80,0.15)`, borderRadius: 0,
    color: C.fg, fontSize: 13, width: '100%', padding: '8px 10px', outline: 'none' as const,
  }
  const label = { color: C.muted, fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase' as const, marginBottom: 4, display: 'block' }
  const tabBtn = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase',
    color: active ? C.navy : C.muted, borderBottom: `2px solid ${active ? C.sage : 'transparent'}`,
    backgroundColor: 'transparent', cursor: 'pointer',
  })

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.45)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ backgroundColor: '#fff', border: `1px solid ${C.border}`, width: '100%', maxWidth: showPreview ? 860 : 560, padding: 24, maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <Mail style={{ width: 16, height: 16, color: C.sage }} />
          <h2 style={{ fontFamily: C.serif, color: C.navy, fontSize: 20, fontWeight: 400 }}>Review &amp; send</h2>
        </div>

        {draft.addressWarning && (
          <div style={{ marginBottom: 12, padding: '10px 12px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: 12.5, lineHeight: 1.5 }}>
            <AlertTriangle style={{ width: 14, height: 14, display: 'inline', marginRight: 6, verticalAlign: -2 }} />
            {draft.addressWarning}
          </div>
        )}

        {draft.isTac && (draft.blockingIssues?.length ?? 0) > 0 && (
          <div style={{ marginBottom: 12, padding: '10px 12px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#991B1B', fontSize: 12.5, lineHeight: 1.6 }}>
            <strong>The TAC will reject this invoice as it stands:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {draft.blockingIssues!.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
          </div>
        )}

        {draft.to !== undefined && (
          <div style={{ marginBottom: 12 }}>
            <span style={label}>To</span>
            <div style={{ ...inp, backgroundColor: draft.isTac ? '#F3F7F5' : '#F5F0EB', color: C.muted }}>
              {draft.to || '— not set —'}
            </div>
            {draft.recipientLabel && (
              <p style={{ color: C.muted, fontSize: 11, marginTop: 4 }}>{draft.recipientLabel}</p>
            )}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <span style={label}>Subject</span>
          <input value={subject} onChange={e => setSubject(e.target.value)} style={inp} />
        </div>

        <div style={{ marginBottom: 12 }}>
          <span style={label}>CC <span style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></span>
          <input value={cc} onChange={e => setCc(e.target.value)} placeholder="name@example.com, second@example.com" style={inp} />
          {draft.standingCc && (
            <p style={{ color: C.muted, fontSize: 11, marginTop: 4 }}>
              Always CC&apos;d for this client: {draft.standingCc}
            </p>
          )}
        </div>

        <div style={{ marginBottom: showPreview ? 16 : 8 }}>
          <span style={label}>Message</span>
          <textarea value={message} onChange={e => setMessage(e.target.value)} rows={showPreview ? 5 : 10}
            style={{ ...inp, resize: 'vertical', lineHeight: 1.5, fontFamily: 'inherit' }} />
        </div>

        {showPreview && blockingIssues.length > 0 && (
          <div style={{ display: 'flex', gap: 8, backgroundColor: 'rgba(220,38,38,0.07)', border: '1px solid rgba(220,38,38,0.25)', padding: '10px 12px', marginBottom: 16 }}>
            <AlertTriangle style={{ width: 15, height: 15, color: '#dc2626', flexShrink: 0, marginTop: 1 }} />
            <div style={{ fontSize: 12, color: '#991b1b', lineHeight: 1.5 }}>
              <strong>This can&apos;t be sent yet:</strong> {blockingIssues.join(' ')}
              <div style={{ marginTop: 4, color: '#b91c1c' }}>Close this window and fix it on the {documentLabel} first.</div>
            </div>
          </div>
        )}

        {showPreview && (
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', borderBottom: `1px solid ${C.border}`, marginBottom: 12 }}>
              {previewUrl && <button type="button" style={tabBtn(tab === 'email')} onClick={() => setTab('email')}>Email preview</button>}
              {pdfUrl && <button type="button" style={tabBtn(tab === 'pdf')} onClick={() => setTab('pdf')}>Document (PDF)</button>}
            </div>

            {tab === 'email' && previewUrl && (
              <div style={{ border: `1px solid ${C.border}`, height: 420, position: 'relative', backgroundColor: '#F5F0EB' }}>
                {emailLoading && !emailHtml && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 12, gap: 8 }}>
                    <Loader2 style={{ width: 14, height: 14 }} className="animate-spin" />Loading preview…
                  </div>
                )}
                {emailError && !emailHtml && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626', fontSize: 12, padding: 16, textAlign: 'center' }}>
                    {emailError}
                  </div>
                )}
                {emailHtml && (
                  <iframe title="Email preview" srcDoc={emailHtml} sandbox=""
                    style={{ width: '100%', height: '100%', border: 'none', backgroundColor: '#fff', opacity: emailLoading ? 0.6 : 1, transition: 'opacity 120ms' }} />
                )}
              </div>
            )}

            {tab === 'pdf' && pdfUrl && (
              <div style={{ border: `1px solid ${C.border}`, height: 420, position: 'relative', backgroundColor: '#F5F0EB' }}>
                {pdfLoading && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.muted, fontSize: 12, gap: 8 }}>
                    <Loader2 style={{ width: 14, height: 14 }} className="animate-spin" />Loading document…
                  </div>
                )}
                {pdfError && (
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626', fontSize: 12, padding: 16, textAlign: 'center' }}>
                    {pdfError}
                  </div>
                )}
                {pdfBlobUrl && <iframe title="Document preview" src={pdfBlobUrl} style={{ width: '100%', height: '100%', border: 'none' }} />}
              </div>
            )}

            {/* Safari on iOS renders a PDF in an <iframe> as a single,
                non-scrollable first page, so the Scope of Work and Terms pages
                are unreachable inline. Opening the blob in its own tab hands it
                to the OS viewer, where every page scrolls. */}
            {tab === 'pdf' && pdfBlobUrl && (
              <div style={{ marginTop: 10 }}>
                <a href={pdfBlobUrl} target="_blank" rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', border: `1px solid ${C.border}`, fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: C.navy, textDecoration: 'none' }}>
                  <ExternalLink style={{ width: 12, height: 12, flexShrink: 0 }} />Open all pages
                </a>
                <p style={{ color: C.muted, fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>
                  The Scope of Work and Terms &amp; Conditions follow the summary page. On a phone, open all pages to reach them — iPhone only renders the first page inline.
                </p>
              </div>
            )}
          </div>
        )}

        {!showPreview && (
          <p style={{ color: C.muted, fontSize: 11, marginBottom: 20 }}>
            Your logo, the quote summary with approve buttons, and your sign-off are added automatically. Each client gets a link to their quote — no PDF attached, so it always shows the current price and details.
          </p>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button onClick={onClose} disabled={sending}
            style={{ border: `1px solid ${C.border}`, color: C.muted, backgroundColor: '#fff', padding: '9px 18px', fontSize: 11, letterSpacing: '0.08em', cursor: 'pointer' }}
            className="uppercase hover:opacity-80 transition-opacity">Cancel</button>
          <button onClick={() => onSend(subject, message, cc)} disabled={sending || !subject.trim() || !message.trim() || blockingIssues.length > 0}
            style={{ backgroundColor: C.navy, color: '#fff', border: 'none', padding: '9px 20px', fontSize: 11, letterSpacing: '0.08em', cursor: sending ? 'default' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, opacity: sending ? 0.7 : 1 }}
            className="uppercase hover:opacity-90 transition-opacity">
            {sending && <Loader2 style={{ width: 13, height: 13 }} className="animate-spin" />}
            Send email
          </button>
        </div>
      </div>
    </div>
  )
}
