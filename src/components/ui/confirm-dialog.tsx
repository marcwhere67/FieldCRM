'use client'

import { useEffect, useState } from 'react'

// Promise-based branded confirm — replaces the browser's native confirm().
// Call `confirmDialog({...})` anywhere; it resolves true/false. A single
// <ConfirmHost/> mounted in the app layout renders the modal.

interface ConfirmOptions {
  title?: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}
type Request = ConfirmOptions & { resolve: (v: boolean) => void }

let emit: ((r: Request) => void) | null = null

export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    // Fallback to native confirm if the host isn't mounted (e.g. SSR edge).
    if (!emit) { resolve(typeof window !== 'undefined' ? window.confirm(opts.message) : false); return }
    emit({ ...opts, resolve })
  })
}

const SERIF = "var(--font-cormorant,'Cormorant Garamond',Georgia,serif)"

export function ConfirmHost() {
  const [req, setReq] = useState<Request | null>(null)
  const close = (v: boolean) => { req?.resolve(v); setReq(null) }

  useEffect(() => {
    emit = setReq
    return () => { emit = null }
  }, [])

  useEffect(() => {
    if (!req) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close(false)
      if (e.key === 'Enter') close(true)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req])

  if (!req) return null
  const confirmColor = req.danger ? '#dc2626' : '#2C3E50'

  return (
    <div onMouseDown={() => close(false)}
      style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(28,42,53,0.5)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true"
        style={{ backgroundColor: '#fff', maxWidth: 400, width: '100%', border: '1px solid rgba(44,62,80,0.12)', boxShadow: '0 12px 44px rgba(28,42,53,0.28)' }}>
        <div style={{ padding: '22px 24px 18px' }}>
          <p style={{ fontFamily: SERIF, color: '#2C3E50', fontSize: 20, fontWeight: 400, marginBottom: 8 }}>
            {req.title ?? (req.danger ? 'Are you sure?' : 'Confirm')}
          </p>
          <p style={{ color: '#4A5A65', fontSize: 14, lineHeight: 1.55 }}>{req.message}</p>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', padding: '0 24px 20px' }}>
          <button onClick={() => close(false)}
            style={{ padding: '9px 16px', fontSize: 11, letterSpacing: '0.08em', border: '1px solid rgba(44,62,80,0.15)', background: '#fff', color: '#4A5A65', cursor: 'pointer' }}
            className="uppercase hover:opacity-80 transition-opacity">
            {req.cancelText ?? 'Cancel'}
          </button>
          <button onClick={() => close(true)} autoFocus
            style={{ padding: '9px 18px', fontSize: 11, letterSpacing: '0.08em', border: 'none', background: confirmColor, color: '#fff', cursor: 'pointer' }}
            className="uppercase hover:opacity-90 transition-opacity">
            {req.confirmText ?? (req.danger ? 'Delete' : 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
