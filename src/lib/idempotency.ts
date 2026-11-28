// Server-side idempotency for replayable field mutations (SPEC.md §1.6;
// AUDIT-vs-SPEC P2-11 / P3-15).
//
// The offline outbox sends one `Idempotency-Key` header per queued operation.
// `withIdempotency` runs the wrapped handler at most once per (org, key) and
// returns the stored response on every replay — so a retried or resumed sync
// can never create duplicate clock-ins, notes or photos.
//
// Design notes:
//   * No key on the request  → run normally (backward compatible; existing
//     online callers are unaffected until they opt in).
//   * The unique (org_id, key) index IS the concurrency gate. The first request
//     wins the claim; a concurrent duplicate hits 23505 and takes the replay
//     path.
//   * Only 2xx/4xx are persisted for replay — those are deterministic. A 5xx or
//     a thrown error releases the claim so the outbox can retry cleanly instead
//     of being pinned to a stored failure or a stuck in-flight claim.
//   * Bookkeeping never breaks the real work: if the claim insert errors for a
//     reason other than a conflict, we just run the handler unguarded.
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

const HEADER = 'idempotency-key'
const TABLE = 'idempotency_keys'

export interface IdempotencyContext {
  /** The caller's authed client — RLS scopes the key rows to their org. */
  supabase: SupabaseClient
  orgId: string
  /** Short route tag stored for debugging, e.g. `timeclock/punch`. */
  route: string
}

/** Reads and trims the Idempotency-Key header; null when absent/blank. */
export function idempotencyKey(req: Request): string | null {
  const raw = req.headers.get(HEADER)
  const key = raw?.trim()
  return key && key.length > 0 ? key : null
}

export async function withIdempotency(
  req: Request,
  ctx: IdempotencyContext,
  handler: () => Promise<NextResponse>,
): Promise<NextResponse> {
  const key = idempotencyKey(req)
  if (!key) return handler()

  const { supabase, orgId, route } = ctx

  // 1. Claim the key.
  const claim = await supabase
    .from(TABLE)
    .insert({ org_id: orgId, key, route })
    .select('id')
    .single()

  if (claim.error) {
    if (claim.error.code === '23505') return replay(supabase, orgId, key)
    // Bookkeeping failure that isn't a conflict — don't block the mutation.
    return handler()
  }

  const claimId = claim.data.id as string

  // 2. Run the handler; 5xx/throw releases the claim so a retry can re-run.
  let response: NextResponse
  try {
    response = await handler()
  } catch (err) {
    await release(supabase, claimId)
    throw err
  }

  if (response.status >= 500) {
    await release(supabase, claimId)
    return response
  }

  // 3. Finalise: store the deterministic outcome for future replays.
  const snapshot = await snapshotJson(response)
  await supabase
    .from(TABLE)
    .update({ status_code: response.status, response_json: snapshot })
    .eq('id', claimId)

  return response
}

/** Returns the stored response for a key, or 409 if the original is still in flight. */
async function replay(supabase: SupabaseClient, orgId: string, key: string): Promise<NextResponse> {
  const existing = await supabase
    .from(TABLE)
    .select('status_code, response_json')
    .eq('org_id', orgId)
    .eq('key', key)
    .single()

  if (existing.data?.status_code != null) {
    return NextResponse.json(existing.data.response_json ?? null, { status: existing.data.status_code })
  }
  // Claim exists but hasn't finalised — the first request is still running.
  // Safe to retry shortly; the outbox backs off and tries again.
  return NextResponse.json(
    { error: 'This action is already being processed. It will finish shortly.' },
    { status: 409 },
  )
}

async function release(supabase: SupabaseClient, id: string): Promise<void> {
  await supabase.from(TABLE).delete().eq('id', id)
}

/**
 * Clones the response to read its JSON body without consuming the original.
 * Non-JSON bodies (redirects, streams) store null — the wrapped routes all
 * return JSON, so a replay reproduces them faithfully.
 */
async function snapshotJson(response: NextResponse): Promise<unknown> {
  try {
    return await response.clone().json()
  } catch {
    return null
  }
}
