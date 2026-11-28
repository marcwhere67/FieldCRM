// The one entry point field UI uses to perform a mutation (AUDIT-vs-SPEC P2-11,
// Phase 3). Online-first with a durable fallback:
//
//   * Offline, or the network throws, or the server returns a transient error
//     (5xx/408/429/409) → the mutation is queued in the outbox and drains later.
//   * Server returns 2xx → done live, the parsed response is returned.
//   * Server returns a deterministic 4xx (bad input, forbidden) → thrown as a
//     SubmitError so the caller shows it now; queuing a doomed request would
//     only surface the same error later.
//
// The idempotency key is generated up front and used for both the live attempt
// and the queued fallback, so a request that actually reached the server but
// whose response was lost cannot be applied twice.

import { enqueue } from './outbox'
import { buildRequestInit, classifyResponse } from './sync'
import type { OutboxDraft, OutboxRecord } from './types'

export interface SubmitResult<T> {
  /** true when the mutation went to the outbox instead of completing live. */
  queued: boolean
  /** The server response, present when `queued` is false. */
  data?: T
  /** The queued record, present when `queued` is true. */
  record?: OutboxRecord
}

/** A deterministic rejection the user must act on now (not queued). */
export class SubmitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SubmitError'
  }
}

function offline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

export async function submitOrQueue<T = unknown>(draft: OutboxDraft): Promise<SubmitResult<T>> {
  const id = crypto.randomUUID()

  // Straight to the queue when we already know we're offline.
  if (offline()) return queue<T>(draft, id)

  // Send exactly what the drain would send (same helper), so a later retry is
  // byte-identical and the server dedupes on the shared Idempotency-Key.
  const probe: OutboxRecord = { id, createdAt: Date.now(), status: 'queued', attempts: 0, ...draft }

  let res: Response
  try {
    res = await fetch(probe.url, buildRequestInit(probe))
  } catch {
    return queue<T>(draft, id) // network dropped mid-flight
  }

  const result = await classifyResponse(res)
  if (result.kind === 'sent') {
    return { queued: false, data: await safeJson<T>(res) }
  }
  if (result.kind === 'retry') {
    return queue<T>(draft, id) // transient — let the outbox keep trying
  }
  throw new SubmitError(result.reason)
}

async function queue<T>(draft: OutboxDraft, id: string): Promise<SubmitResult<T>> {
  const record = await enqueue(draft, id)
  return { queued: true, record }
}

async function safeJson<T>(res: Response): Promise<T | undefined> {
  try {
    return (await res.json()) as T
  } catch {
    return undefined
  }
}
