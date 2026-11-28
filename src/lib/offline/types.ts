// Offline outbox — queued field mutations (AUDIT-vs-SPEC P2-11).
//
// A record is a self-contained description of one HTTP mutation to replay when
// connectivity returns. `id` doubles as the server `Idempotency-Key`, so a
// resumed or retried sync of the same record is exactly-once end to end
// (see `src/lib/idempotency.ts`). The binary for a photo lives in `blob` —
// IndexedDB stores Blobs natively, so we never base64-inflate it.

export type OutboxStatus =
  | 'queued'  // waiting to send (initial state, or a transient failure to retry)
  | 'syncing' // in flight right now
  | 'failed'  // a deterministic 4xx — won't fix itself, needs the user

export type OutboxMethod = 'POST' | 'PATCH' | 'PUT' | 'DELETE'

/** Coarse category, used only for grouping/iconography in the pending sheet. */
export type OutboxKind = 'clock' | 'note' | 'photo' | 'other'

export interface OutboxRecord {
  /** uuid; also sent as the Idempotency-Key header. */
  id: string
  /** epoch ms — the FIFO ordering key for draining. */
  createdAt: number
  kind: OutboxKind
  /** Short human summary for the pending list, e.g. "Photo · 12 Rose St". */
  label: string

  url: string
  method: OutboxMethod
  /** JSON payload; omitted for multipart (blob) records. */
  jsonBody?: unknown

  /** Present for photo uploads — sent as multipart/form-data. */
  blob?: Blob
  /** Multipart field name for the blob (default "file"). */
  blobField?: string
  blobFilename?: string
  /** Extra multipart string fields to accompany the blob. */
  extraForm?: Record<string, string>

  /** id of a record that must sync successfully before this one may send. */
  dependsOn?: string

  status: OutboxStatus
  attempts: number
  lastError?: string
  /** epoch ms; set by backoff so the drainer skips a record until it's due. */
  nextAttemptAt?: number
}

/** The caller-supplied fields; the store fills in id/createdAt/status/attempts. */
export type OutboxDraft = Omit<OutboxRecord, 'id' | 'createdAt' | 'status' | 'attempts'>

export interface OutboxCounts {
  queued: number
  syncing: number
  failed: number
  total: number
}
