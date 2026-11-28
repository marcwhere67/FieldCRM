'use client'

// Client-side lifecycle for the offline outbox (AUDIT-vs-SPEC P2-11, Phase 2).
// Owns *when* to drain — on reconnect, on tab focus, right after a queued write,
// and on a slow safety-net interval so backed-off records eventually retry. The
// drain logic itself lives in `@/lib/offline/sync`; this is just the trigger
// surface plus the context the Phase-4 indicator reads.

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { drain, retryFailed, retryOne } from '@/lib/offline/sync'
import { listOutbox, removeOutbox, OUTBOX_CHANGED_EVENT } from '@/lib/offline/outbox'
import type { OutboxCounts, OutboxRecord } from '@/lib/offline/types'

interface SyncContextValue {
  online: boolean
  counts: OutboxCounts
  /** The queued records themselves, for the pending-items sheet. */
  records: OutboxRecord[]
  syncing: boolean
  /** Force a drain now (e.g. a "Sync now" button). */
  syncNow: () => Promise<void>
  /** Requeue every failed record and drain. */
  retryAll: () => Promise<void>
  /** Requeue one failed record and drain. */
  retryItem: (id: string) => Promise<void>
  /** Discard a record from the queue without sending it. */
  dismissItem: (id: string) => Promise<void>
  /** Re-read the queue without draining. */
  refresh: () => Promise<void>
}

const EMPTY_COUNTS: OutboxCounts = { queued: 0, syncing: 0, failed: 0, total: 0 }

function deriveCounts(records: OutboxRecord[]): OutboxCounts {
  const c: OutboxCounts = { queued: 0, syncing: 0, failed: 0, total: records.length }
  for (const r of records) c[r.status]++
  return c
}
const SyncContext = createContext<SyncContextValue | null>(null)

/** Retry backed-off records at least this often while the tab is open + online. */
const SAFETY_NET_MS = 30_000

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext)
  if (!ctx) throw new Error('useSync must be used within <SyncProvider>')
  return ctx
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  // Lazy init reads connectivity at first render (client) — avoids a synchronous
  // setState in the mount effect. SSR has no navigator, so it assumes online.
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true))
  const [counts, setCounts] = useState<OutboxCounts>(EMPTY_COUNTS)
  const [records, setRecords] = useState<OutboxRecord[]>([])
  const [syncing, setSyncing] = useState(false)
  const runningRef = useRef(false)

  const refresh = useCallback(async () => {
    try {
      const list = await listOutbox()
      setRecords(list)
      setCounts(deriveCounts(list)) // one query feeds both the badge and the sheet
    } catch {
      // IndexedDB unavailable (private mode / SSR) — leave state as-is.
    }
  }, [])

  const syncNow = useCallback(async () => {
    if (runningRef.current) return // the engine also guards, but avoid churn
    runningRef.current = true
    setSyncing(true)
    try {
      await drain()
    } finally {
      runningRef.current = false
      setSyncing(false)
      await refresh()
    }
  }, [refresh])

  const retryAll = useCallback(async () => {
    await retryFailed()
    await syncNow()
  }, [syncNow])

  const retryItem = useCallback(async (id: string) => {
    await retryOne(id)
    await syncNow()
  }, [syncNow])

  const dismissItem = useCallback(async (id: string) => {
    await removeOutbox(id)
    await refresh()
  }, [refresh])

  useEffect(() => {
    // Read the persisted queue count on mount so the badge is correct even when
    // we load offline with a backlog. refresh() only setStates after an await
    // (reading IndexedDB — an external store), so it isn't a synchronous render
    // cascade; the rule can't see through the async hop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh()

    const onOnline = () => { setOnline(true); void syncNow() }
    const onOffline = () => setOnline(false)
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void syncNow()
    }
    const onChanged = () => { void refresh(); if (navigator.onLine) void syncNow() }

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(OUTBOX_CHANGED_EVENT, onChanged)

    // Drain a queue left over from a previous session on mount.
    if (navigator.onLine) void syncNow()

    const interval = setInterval(() => {
      if (navigator.onLine) void syncNow()
    }, SAFETY_NET_MS)

    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(OUTBOX_CHANGED_EVENT, onChanged)
      clearInterval(interval)
    }
  }, [refresh, syncNow])

  return (
    <SyncContext.Provider
      value={{ online, counts, records, syncing, syncNow, retryAll, retryItem, dismissItem, refresh }}
    >
      {children}
    </SyncContext.Provider>
  )
}
