'use client'

// Connectivity + outbox status for the field header (AUDIT-vs-SPEC P2-11, Phase 4).
// A compact pill shows online/offline and the pending count; clicking it opens a
// sheet listing every queued mutation with its state, a per-item retry for
// failures, and a "sync now / retry all" footer. Reads everything from useSync().

import { useState } from 'react'
import {
  Wifi, WifiOff, RefreshCw, Clock, Image as ImageIcon, FileText,
  AlertCircle, Check, X, Loader2,
} from 'lucide-react'
import {
  Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useSync } from '@/components/offline/sync-provider'
import type { OutboxRecord, OutboxStatus } from '@/lib/offline/types'

const STATUS_STYLE: Record<OutboxStatus, { label: string; color: string; bg: string }> = {
  queued: { label: 'Queued', color: '#B45309', bg: 'rgba(180,83,9,0.10)' },
  syncing: { label: 'Syncing', color: '#1D4ED8', bg: 'rgba(29,78,216,0.10)' },
  failed: { label: 'Failed', color: '#DC2626', bg: 'rgba(220,38,38,0.10)' },
}

function KindIcon({ kind }: { kind: OutboxRecord['kind'] }) {
  const style = { width: 15, height: 15, color: '#76A58F' }
  if (kind === 'photo') return <ImageIcon style={style} />
  if (kind === 'clock') return <Clock style={style} />
  return <FileText style={style} />
}

function timeAgo(ms: number): string {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export function OfflineIndicator() {
  const { online, counts, records, syncing, syncNow, retryAll, retryItem, dismissItem } = useSync()
  const [open, setOpen] = useState(false)

  // Nothing to report and connected — keep a quiet "Online" so field staff can
  // trust it, but no attention-grabbing colour.
  const pending = counts.total
  const label = !online ? 'Offline' : syncing ? 'Syncing' : pending > 0 ? 'Pending' : 'Online'
  const dotColor = !online ? '#F59E0B' : pending > 0 || syncing ? '#76A58F' : '#4ADE80'

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* base-ui's Trigger renders a <button> by default — props apply directly. */}
      <DialogTrigger
        aria-label={`Sync status: ${label}${pending ? `, ${pending} pending` : ''}`}
        style={{ color: 'rgba(255,255,255,0.75)', height: 32 }}
        className="flex items-center gap-2 px-2.5 rounded-none hover:bg-white/10 transition-colors"
      >
        {!online
          ? <WifiOff style={{ width: 15, height: 15, color: dotColor }} />
          : syncing
            ? <Loader2 style={{ width: 15, height: 15, color: dotColor }} className="animate-spin" />
            : <Wifi style={{ width: 15, height: 15, color: dotColor }} />}
        <span className="hidden sm:inline" style={{ fontSize: 11, letterSpacing: '0.04em' }}>{label}</span>
        {pending > 0 && (
          <span
            style={{ backgroundColor: counts.failed > 0 ? '#DC2626' : '#76A58F', color: '#fff', fontSize: 10, minWidth: 16, height: 16 }}
            className="flex items-center justify-center rounded-full px-1 font-medium"
          >
            {pending}
          </span>
        )}
      </DialogTrigger>

      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {online ? <Wifi className="w-4 h-4 text-[#76A58F]" /> : <WifiOff className="w-4 h-4 text-amber-500" />}
            {online ? 'Connected' : 'Working offline'}
          </DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground -mt-1">
          {online
            ? pending > 0
              ? 'These actions are saved on this device and will sync automatically.'
              : 'Everything is synced. Nothing is waiting to send.'
            : 'Your work is saved on this device and will send as soon as you’re back online.'}
        </p>

        {records.length > 0 && (
          <div className="max-h-72 overflow-y-auto -mx-1 px-1 divide-y divide-[rgba(44,62,80,0.08)]">
            {records.map(rec => {
              const s = STATUS_STYLE[rec.status]
              return (
                <div key={rec.id} className="flex items-start gap-3 py-2.5">
                  <div className="mt-0.5"><KindIcon kind={rec.kind} /></div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[#1C2A35] truncate">{rec.label}</span>
                      <span style={{ color: s.color, backgroundColor: s.bg, fontSize: 9, letterSpacing: '0.08em' }}
                        className="uppercase px-1.5 py-0.5 rounded-full shrink-0">
                        {s.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#74808B]">
                      {timeAgo(rec.createdAt)}
                      {rec.attempts > 0 && rec.status !== 'failed' ? ` · attempt ${rec.attempts + 1}` : ''}
                    </p>
                    {rec.status === 'failed' && rec.lastError && (
                      <p className="text-[11px] text-[#DC2626] flex items-start gap-1 mt-0.5">
                        <AlertCircle className="w-3 h-3 mt-0.5 shrink-0" />
                        <span>{rec.lastError}</span>
                      </p>
                    )}
                  </div>
                  {rec.status === 'failed' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => retryItem(rec.id)} title="Retry"
                        className="p-1 text-[#76A58F] hover:bg-[rgba(118,165,143,0.1)] rounded">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => dismissItem(rec.id)} title="Discard"
                        className="p-1 text-[#74808B] hover:bg-black/5 rounded">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {records.length === 0 && (
          <div className="flex items-center gap-2 text-sm text-[#76A58F] py-2">
            <Check className="w-4 h-4" /> All caught up
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[#74808B]">
            {counts.failed > 0 ? `${counts.failed} need attention` : `${pending} pending`}
          </span>
          <div className="flex items-center gap-2">
            {counts.failed > 0 && (
              <button onClick={() => retryAll()}
                className="text-[11px] uppercase tracking-wide text-[#76A58F] border border-[rgba(118,165,143,0.3)] px-3 py-1.5 hover:bg-[rgba(118,165,143,0.08)] transition-colors">
                Retry all
              </button>
            )}
            <button onClick={() => syncNow()} disabled={!online || syncing}
              className="text-[11px] uppercase tracking-wide text-white bg-[#76A58F] px-3 py-1.5 hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center gap-1.5">
              {syncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              Sync now
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
