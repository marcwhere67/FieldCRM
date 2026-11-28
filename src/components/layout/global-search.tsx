'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'

interface Hit { id: string; label: string; sub: string; href: string }
interface Results { clients: Hit[]; quotes: Hit[]; invoices: Hit[] }

const EMPTY: Results = { clients: [], quotes: [], invoices: [] }

export function GlobalSearch() {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Results>(EMPTY)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onDown(e: MouseEvent) { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // Debounced fetch — all setState lives in deferred callbacks, never
  // synchronously in the effect body (react-hooks/set-state-in-effect).
  useEffect(() => {
    const term = q.trim()
    let cancelled = false
    if (term.length < 2) {
      Promise.resolve().then(() => { if (!cancelled) { setResults(EMPTY); setLoading(false) } })
      return () => { cancelled = true }
    }
    const t = setTimeout(() => {
      setLoading(true)
      fetch(`/api/search?q=${encodeURIComponent(term)}`)
        .then(r => r.ok ? r.json() : EMPTY)
        .then((data: Results) => { if (!cancelled) { setResults(data); setLoading(false) } })
        .catch(() => { if (!cancelled) setLoading(false) })
    }, 180)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  const groups: [string, Hit[]][] = [['Clients', results.clients], ['Quotes', results.quotes], ['Invoices', results.invoices]]
  const hasResults = groups.some(([, hits]) => hits.length > 0)

  function go(href: string) {
    setOpen(false); setQ('')
    router.push(href)
  }

  return (
    <div ref={wrapRef} className="relative hidden md:block w-56">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none" style={{ color: 'rgba(255,255,255,0.25)' }} />
      <input
        value={q}
        onChange={e => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}
        placeholder="Search clients, quotes, invoices…"
        style={{ backgroundColor: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)', color: '#fff', fontSize: 12, height: 32, width: '100%', paddingLeft: 32, paddingRight: 10, outline: 'none' }}
        className="rounded-none placeholder:text-white/25 focus:border-[#76A58F]"
      />
      {open && q.trim().length >= 2 && (
        <div style={{ position: 'absolute', top: '100%', right: 0, left: 0, marginTop: 4, backgroundColor: '#fff', border: '1px solid rgba(44,62,80,0.12)', boxShadow: '0 6px 24px rgba(44,62,80,0.18)', zIndex: 50, maxHeight: 420, overflowY: 'auto', minWidth: 300 }}>
          {!hasResults ? (
            <div style={{ padding: '16px', textAlign: 'center', color: '#74808B', fontSize: 12 }}>
              {loading ? 'Searching…' : `No matches for “${q.trim()}”`}
            </div>
          ) : (
            groups.filter(([, hits]) => hits.length > 0).map(([label, hits]) => (
              <div key={label}>
                <div style={{ padding: '8px 14px 4px', color: '#74808B', fontSize: 9, letterSpacing: '0.15em', textTransform: 'uppercase' }}>{label}</div>
                {hits.map(hit => (
                  <button key={hit.id} onMouseDown={e => { e.preventDefault(); go(hit.href) }}
                    style={{ width: '100%', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '8px 14px', background: 'transparent', border: 'none', borderBottom: '1px solid rgba(44,62,80,0.06)', cursor: 'pointer', textAlign: 'left' }}
                    className="hover:bg-[#F5F0EB]">
                    <span style={{ color: '#2C3E50', fontSize: 13, fontWeight: label === 'Clients' ? 500 : 400, fontFamily: label === 'Clients' ? undefined : 'monospace' }} className="truncate">{hit.label}</span>
                    {hit.sub && <span style={{ color: '#74808B', fontSize: 11, flexShrink: 0 }} className="truncate">{hit.sub}</span>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
