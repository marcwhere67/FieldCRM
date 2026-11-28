// Offline outbox store — the durable queue of field mutations to replay on
// reconnect (AUDIT-vs-SPEC P2-11, Phase 1). Persistence only: enqueue, read,
// update status, remove. The sync engine (Phase 2) is a separate module that
// drains what this stores.

import { OUTBOX_STORE, idbPut, idbGet, idbGetAll, idbDelete, idbClear } from './db'
import type { OutboxRecord, OutboxDraft, OutboxStatus, OutboxCounts } from './types'

/** Dispatched on the window after the queue changes, so a mounted SyncProvider
 *  can refresh its badge and nudge a drain without polling. No-op off-browser. */
export const OUTBOX_CHANGED_EVENT = 'fieldcrm:outbox-changed'
function notifyChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
}

/** Generates the record id, which is also the server Idempotency-Key. */
function newId(): string {
  // crypto.randomUUID is available in every browser we target and in Node 20+.
  return crypto.randomUUID()
}

// createdAt is the FIFO drain key, so it must be strictly increasing — two
// enqueues in the same millisecond would otherwise tie, and IndexedDB getAll()
// returns ties in key (uuid) order, not insertion order, silently scrambling
// the queue and the dependency gate. This keeps it monotonic within a session.
let lastTs = 0
function nextTimestamp(): number {
  const now = Date.now()
  lastTs = now > lastTs ? now : lastTs + 1
  return lastTs
}

/**
 * Queues a mutation and returns the stored record. An `id` may be supplied so an
 * online-first attempt that failed can be persisted under the SAME idempotency
 * key it already tried with — the drain then reconciles server-side.
 */
export async function enqueue(draft: OutboxDraft, id: string = newId()): Promise<OutboxRecord> {
  const record: OutboxRecord = {
    id,
    createdAt: nextTimestamp(),
    status: 'queued',
    attempts: 0,
    ...draft,
  }
  await idbPut(OUTBOX_STORE, record)
  notifyChanged()
  return record
}

/** All records, oldest first (the order the drainer must send them in). */
export async function listOutbox(): Promise<OutboxRecord[]> {
  const all = await idbGetAll<OutboxRecord>(OUTBOX_STORE)
  return all.sort((a, b) => a.createdAt - b.createdAt)
}

export function getOutbox(id: string): Promise<OutboxRecord | undefined> {
  return idbGet<OutboxRecord>(OUTBOX_STORE, id)
}

export async function counts(): Promise<OutboxCounts> {
  const all = await idbGetAll<OutboxRecord>(OUTBOX_STORE)
  const c: OutboxCounts = { queued: 0, syncing: 0, failed: 0, total: all.length }
  for (const r of all) c[r.status]++
  return c
}

/** Merges a patch into a record (used by the sync engine to move state). */
export async function updateOutbox(
  id: string,
  patch: Partial<Omit<OutboxRecord, 'id'>>,
): Promise<OutboxRecord | undefined> {
  const existing = await getOutbox(id)
  if (!existing) return undefined
  const next = { ...existing, ...patch }
  await idbPut(OUTBOX_STORE, next)
  return next
}

export function setStatus(id: string, status: OutboxStatus): Promise<OutboxRecord | undefined> {
  return updateOutbox(id, { status })
}

/** Confirmed synced (or explicitly discarded) — drop it from the queue. */
export function removeOutbox(id: string): Promise<undefined> {
  return idbDelete(OUTBOX_STORE, id)
}

/** Test/reset helper — empties the queue. */
export function clearOutbox(): Promise<undefined> {
  return idbClear(OUTBOX_STORE)
}
