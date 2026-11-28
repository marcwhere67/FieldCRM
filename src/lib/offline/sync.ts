// Offline sync engine — drains the outbox against the network (AUDIT-vs-SPEC
// P2-11, Phase 2). Persistence lives in `outbox.ts`; this module decides *when*
// and *how* each queued record is sent, and what to do with the result.
//
// Guarantees it upholds:
//   * FIFO — records send oldest-first, so a note precedes the photo attached
//     to it and a clock-in precedes the notes logged against that session.
//   * Concurrency 1 — one drain at a time (a re-entrant call is coalesced),
//     which keeps ordering intact and avoids double-sending.
//   * Exactly-once — every request carries its record id as the Idempotency-Key,
//     so a retry or a resumed drain reconciles server-side (see idempotency.ts).
//   * Deterministic failures stop; transient ones back off. A 4xx (bad input,
//     forbidden) is marked `failed` for the user; network errors, 5xx, 408, 429
//     and the 409 "still processing" reply retry with exponential backoff.

import { listOutbox, getOutbox, setStatus, updateOutbox, removeOutbox } from './outbox'
import type { OutboxRecord } from './types'

export interface DrainSummary {
  sent: number
  failed: number
  retrying: number
  /** Not attempted this pass: backing off, blocked by a dependency, or offline. */
  skipped: number
  ranOffline?: boolean
  alreadyRunning?: boolean
}

export interface DrainOptions {
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch
  /** Injectable clock for tests; defaults to Date.now. */
  now?: () => number
}

/** Give up (mark failed) after this many transient attempts. */
export const MAX_ATTEMPTS = 8
const BACKOFF_BASE_MS = 1000
const BACKOFF_CAP_MS = 5 * 60_000

/** Exponential backoff with a cap, based on attempts already made. */
export function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_BASE_MS * 2 ** attempts, BACKOFF_CAP_MS)
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

// Concurrency gate. A drain requested while one is running sets `rerun` so the
// active drain does another pass when it finishes — nothing is missed, nothing overlaps.
let draining = false
let rerunRequested = false

export async function drain(opts: DrainOptions = {}): Promise<DrainSummary> {
  const empty: DrainSummary = { sent: 0, failed: 0, retrying: 0, skipped: 0 }
  if (isOffline()) return { ...empty, ranOffline: true }
  if (draining) {
    rerunRequested = true
    return { ...empty, alreadyRunning: true }
  }

  draining = true
  const total: DrainSummary = { ...empty }
  try {
    do {
      rerunRequested = false
      const pass = await drainOnce(opts)
      total.sent += pass.sent
      total.failed += pass.failed
      total.retrying += pass.retrying
      total.skipped = pass.skipped // last pass reflects what's still pending
    } while (rerunRequested)
  } finally {
    draining = false
  }
  return total
}

async function drainOnce(opts: DrainOptions): Promise<DrainSummary> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const now = opts.now ?? Date.now
  const summary: DrainSummary = { sent: 0, failed: 0, retrying: 0, skipped: 0 }

  const records = await listOutbox() // oldest first
  for (const rec of records) {
    if (rec.status === 'failed') continue
    if (rec.nextAttemptAt && rec.nextAttemptAt > now()) { summary.skipped++; continue }

    // Dependency gate. A dependency still in the store hasn't synced yet
    // (records are removed on success); if it has failed, this one can't proceed.
    if (rec.dependsOn) {
      const dep = await getOutbox(rec.dependsOn)
      if (dep) {
        if (dep.status === 'failed') {
          await updateOutbox(rec.id, { status: 'failed', lastError: 'A linked action failed, so this was not sent' })
          summary.failed++
        } else {
          summary.skipped++ // dependency still pending — try again next pass
        }
        continue
      }
      // dependency gone = it synced — proceed
    }

    await setStatus(rec.id, 'syncing')
    const result = await sendRecord(rec, fetchImpl)

    if (result.kind === 'sent') {
      await removeOutbox(rec.id)
      summary.sent++
    } else if (result.kind === 'failed') {
      await updateOutbox(rec.id, { status: 'failed', attempts: rec.attempts + 1, lastError: result.reason })
      summary.failed++
    } else {
      // retry — back off, unless we've exhausted attempts
      const attempts = rec.attempts + 1
      if (attempts >= MAX_ATTEMPTS) {
        await updateOutbox(rec.id, { status: 'failed', attempts, lastError: `Gave up after ${attempts} attempts — ${result.reason}` })
        summary.failed++
      } else {
        await updateOutbox(rec.id, {
          status: 'queued',
          attempts,
          lastError: result.reason,
          nextAttemptAt: now() + backoffMs(attempts),
        })
        summary.retrying++
      }
    }
  }
  return summary
}

export type SendResult =
  | { kind: 'sent' }
  | { kind: 'failed'; reason: string }
  | { kind: 'retry'; reason: string }

async function sendRecord(rec: OutboxRecord, fetchImpl: typeof fetch): Promise<SendResult> {
  let res: Response
  try {
    res = await fetchImpl(rec.url, buildRequestInit(rec))
  } catch {
    return { kind: 'retry', reason: 'Network unavailable' }
  }
  return classifyResponse(res)
}

/**
 * Builds the request for a record: multipart when a blob is present, else JSON.
 * Exported so the online-first `submitOrQueue` path sends byte-identically to
 * the outbox drain — same idempotency header, same body encoding.
 */
export function buildRequestInit(rec: OutboxRecord): RequestInit {
  const headers: Record<string, string> = { 'Idempotency-Key': rec.id }

  if (rec.blob) {
    const form = new FormData()
    form.append(rec.blobField ?? 'file', rec.blob, rec.blobFilename)
    for (const [k, v] of Object.entries(rec.extraForm ?? {})) form.append(k, v)
    // No Content-Type header — the runtime sets the multipart boundary.
    return { method: rec.method, headers, body: form }
  }

  headers['Content-Type'] = 'application/json'
  return { method: rec.method, headers, body: JSON.stringify(rec.jsonBody ?? {}) }
}

/** Retry on transient (network/5xx/408/429/409-in-progress); fail on other 4xx. */
export async function classifyResponse(res: Response): Promise<SendResult> {
  if (res.ok) return { kind: 'sent' }
  if (res.status >= 500 || res.status === 408 || res.status === 429 || res.status === 409) {
    return { kind: 'retry', reason: `Server responded ${res.status}` }
  }
  let reason = `Request rejected (${res.status})`
  try {
    const body = await res.clone().json()
    if (body?.error && typeof body.error === 'string') reason = body.error
  } catch {
    // non-JSON body — keep the generic reason
  }
  return { kind: 'failed', reason }
}

/** Requeue every failed record for a manual "retry all" from the UI. */
export async function retryFailed(): Promise<number> {
  const records = await listOutbox()
  const failed = records.filter(r => r.status === 'failed')
  for (const r of failed) {
    await updateOutbox(r.id, { status: 'queued', nextAttemptAt: undefined, lastError: undefined })
  }
  return failed.length
}

/** Requeue a single failed record (per-item retry). */
export async function retryOne(id: string): Promise<void> {
  await updateOutbox(id, { status: 'queued', nextAttemptAt: undefined, lastError: undefined })
}
