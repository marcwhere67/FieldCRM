'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Bell, BellOff, Smartphone } from 'lucide-react'
import {
  getPushState,
  subscribeToPush,
  unsubscribeFromPush,
  pushSupported,
  isStandalone,
  type PushState,
} from '@/lib/push-client'

const C = {
  navy: '#2C3E50', sage: '#5d8c76', cream: '#F5F0EB',
  muted: '#74808B', border: 'rgba(44,62,80,0.09)',
}

// Device-level toggle for new-lead push notifications. Subscriptions are
// per-device, so this reflects/controls only the browser it's rendered in.
export function LeadAlertsToggle() {
  const [state, setState] = useState<PushState | 'loading'>('loading')
  const [busy, setBusy] = useState(false)
  const [needsInstall, setNeedsInstall] = useState(false)

  useEffect(() => {
    let cancelled = false

    // iOS exposes the Push API only inside an installed PWA. If unsupported but
    // we're on iOS Safari (not standalone), guide the user to install first.
    async function detect(): Promise<{ state: PushState; install: boolean }> {
      const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent)
      if (!pushSupported()) return { state: 'unsupported', install: iOS && !isStandalone() }
      try {
        return { state: await getPushState(), install: false }
      } catch {
        return { state: 'unsubscribed', install: false }
      }
    }

    // setState lives in the promise callback (not the effect body) to satisfy
    // react-hooks/set-state-in-effect.
    detect().then(({ state: s, install }) => {
      if (cancelled) return
      setState(s)
      setNeedsInstall(install)
    })

    return () => { cancelled = true }
  }, [])

  async function enable() {
    setBusy(true)
    try {
      const next = await subscribeToPush()
      setState(next)
      if (next === 'subscribed') {
        toast.success('Notifications enabled on this device')
        // Fire a confirmation push so they see it land right away.
        fetch('/api/push/test', { method: 'POST' }).catch(() => {})
      } else if (next === 'denied') {
        toast.error('Notifications are blocked — allow them in your browser settings')
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not enable alerts')
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    setBusy(true)
    try {
      setState(await unsubscribeFromPush())
      toast.success('Notifications turned off on this device')
    } catch {
      toast.error('Could not turn off alerts')
    } finally {
      setBusy(false)
    }
  }

  const subscribed = state === 'subscribed'

  return (
    <div style={{ border: `1px solid ${C.border}`, padding: '14px 16px' }} className="flex items-center justify-between">
      <div>
        <div className="flex items-center gap-2">
          <p style={{ color: C.navy, fontSize: 13, fontWeight: 500 }}>Notifications (this device)</p>
          {subscribed && (
            <span style={{ color: C.sage, backgroundColor: 'rgba(118,165,143,0.12)', fontSize: 9, letterSpacing: '0.12em', padding: '2px 8px' }} className="uppercase">On</span>
          )}
        </div>
        <p style={{ color: C.muted, fontSize: 11, marginTop: 2, maxWidth: 360 }}>
          {state === 'unsupported' && needsInstall
            ? 'Tap Share → Add to Home Screen, open the app from your home screen, then enable alerts here.'
            : state === 'unsupported'
            ? 'This browser can’t receive push notifications.'
            : state === 'denied'
            ? 'Notifications are blocked for this site. Allow them in your browser settings, then reload.'
            : subscribed
            ? 'Push notifications land on this device for new leads, quote decisions, payments, jobs assigned to you, and a reminder the day before each job.'
            : 'Get push notifications on this device for new leads, quote decisions, payments, jobs assigned to you, and a reminder the day before each job.'}
        </p>
      </div>

      {state === 'loading' ? (
        <span style={{ color: C.muted, fontSize: 11 }}>…</span>
      ) : state === 'unsupported' ? (
        <Smartphone className="w-4 h-4" style={{ color: C.muted }} />
      ) : subscribed ? (
        <button onClick={disable} disabled={busy}
          style={{ border: `1px solid rgba(44,62,80,0.15)`, backgroundColor: C.cream, color: '#4A5A65', padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
          className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
          <BellOff className="w-3.5 h-3.5" />{busy ? '…' : 'Turn off'}
        </button>
      ) : (
        <button onClick={enable} disabled={busy || state === 'denied'}
          style={{ border: `1px solid rgba(118,165,143,0.3)`, backgroundColor: C.cream, color: C.sage, padding: '6px 14px', fontSize: 11, letterSpacing: '0.08em' }}
          className="inline-flex items-center gap-1.5 uppercase hover:opacity-80 transition-opacity disabled:opacity-40">
          <Bell className="w-3.5 h-3.5" />{busy ? '…' : 'Enable'}
        </button>
      )}
    </div>
  )
}
