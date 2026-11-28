import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { drain, retryFailed, backoffMs, MAX_ATTEMPTS } from './sync'
import { enqueue, getOutbox, counts, clearOutbox } from './outbox'
import type { OutboxDraft } from './types'

// --- mock fetch -------------------------------------------------------------
interface MockReply { status?: number; body?: unknown }
function mockFetch(handler: (url: string, init: RequestInit) => MockReply | Promise<MockReply>) {
  const calls: { url: string; init: RequestInit }[] = []
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    const r = await handler(String(url), init ?? {})
    return new Response(JSON.stringify(r.body ?? {}), {
      status: r.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as unknown as typeof fetch
  return Object.assign(fn, { calls })
}

const keyOf = (init: RequestInit) => (init.headers as Record<string, string>)['Idempotency-Key']

const note = (label: string): OutboxDraft => ({
  kind: 'note', label, url: `/api/jobs/j1/notes`, method: 'POST',
  jsonBody: { content: label, note_type: 'text' },
})

const FIXED_NOW = 10_000
const clock = { now: () => FIXED_NOW }

describe('sync engine', () => {
  beforeEach(async () => { await clearOutbox() })
  afterEach(() => {
    // ensure no test leaves navigator overridden
    // @ts-expect-error test cleanup
    delete globalThis.navigator
  })

  it('sends queued records oldest-first and removes them on 2xx', async () => {
    const a = await enqueue(note('a'))
    const b = await enqueue(note('b'))
    const fetchImpl = mockFetch(() => ({ status: 201, body: { ok: true } }))

    const summary = await drain({ fetchImpl, now: clock.now })

    expect(summary.sent).toBe(2)
    expect((await counts()).total).toBe(0)
    // FIFO: a before b, each with its own record id as the Idempotency-Key
    expect(fetchImpl.calls.map(c => keyOf(c.init))).toEqual([a.id, b.id])
  })

  it('carries the record id as the Idempotency-Key (exactly-once)', async () => {
    const rec = await enqueue(note('x'))
    const fetchImpl = mockFetch(() => ({ status: 200 }))
    await drain({ fetchImpl, now: clock.now })
    expect(keyOf(fetchImpl.calls[0].init)).toBe(rec.id)
  })

  it('sends multipart when a blob is present, JSON otherwise', async () => {
    await enqueue(note('json one'))
    await enqueue({
      kind: 'photo', label: 'photo', url: '/api/jobs/j1/notes/photo', method: 'POST',
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }),
      blobField: 'file', blobFilename: 'before.jpg',
    })
    const fetchImpl = mockFetch(() => ({ status: 200 }))
    await drain({ fetchImpl, now: clock.now })

    expect(fetchImpl.calls[0].init.body).toBeTypeOf('string') // JSON
    expect(fetchImpl.calls[1].init.body).toBeInstanceOf(FormData) // multipart
    // multipart must NOT set a Content-Type (boundary is runtime-generated)
    expect((fetchImpl.calls[1].init.headers as Record<string, string>)['Content-Type']).toBeUndefined()
  })

  it('marks a deterministic 4xx as failed with the server message', async () => {
    const rec = await enqueue(note('bad'))
    const fetchImpl = mockFetch(() => ({ status: 400, body: { error: 'content: too short' } }))

    const summary = await drain({ fetchImpl, now: clock.now })

    expect(summary.failed).toBe(1)
    const after = await getOutbox(rec.id)
    expect(after?.status).toBe('failed')
    expect(after?.lastError).toBe('content: too short')
  })

  it('retries a 5xx with exponential backoff, staying queued', async () => {
    const rec = await enqueue(note('flaky'))
    const fetchImpl = mockFetch(() => ({ status: 503 }))

    const summary = await drain({ fetchImpl, now: clock.now })

    expect(summary.retrying).toBe(1)
    const after = await getOutbox(rec.id)
    expect(after?.status).toBe('queued')
    expect(after?.attempts).toBe(1)
    expect(after?.nextAttemptAt).toBe(FIXED_NOW + backoffMs(1))
  })

  it('retries on a network error (fetch throws)', async () => {
    const rec = await enqueue(note('offline blip'))
    const fetchImpl = (async () => { throw new Error('network down') }) as unknown as typeof fetch

    const summary = await drain({ fetchImpl, now: clock.now })
    expect(summary.retrying).toBe(1)
    expect((await getOutbox(rec.id))?.status).toBe('queued')
  })

  it('treats 409 (still processing) as retryable, not failed', async () => {
    const rec = await enqueue(note('inflight'))
    const fetchImpl = mockFetch(() => ({ status: 409, body: { error: 'already processing' } }))
    const summary = await drain({ fetchImpl, now: clock.now })
    expect(summary.retrying).toBe(1)
    expect((await getOutbox(rec.id))?.status).toBe('queued')
  })

  it('skips a record whose backoff has not elapsed', async () => {
    const rec = await enqueue(note('waiting'))
    // push its next attempt into the future relative to the injected clock
    const { updateOutbox } = await import('./outbox')
    await updateOutbox(rec.id, { nextAttemptAt: FIXED_NOW + 5000 })
    const fetchImpl = mockFetch(() => ({ status: 200 }))

    const summary = await drain({ fetchImpl, now: clock.now })
    expect(summary.sent).toBe(0)
    expect(summary.skipped).toBe(1)
    expect(fetchImpl.calls).toHaveLength(0)
  })

  it('gives up after MAX_ATTEMPTS and marks failed', async () => {
    const rec = await enqueue(note('doomed'))
    const { updateOutbox } = await import('./outbox')
    await updateOutbox(rec.id, { attempts: MAX_ATTEMPTS - 1 })
    const fetchImpl = mockFetch(() => ({ status: 500 }))

    const summary = await drain({ fetchImpl, now: clock.now })
    expect(summary.failed).toBe(1)
    expect((await getOutbox(rec.id))?.status).toBe('failed')
  })

  describe('dependencies', () => {
    it('sends a dependency before its dependent, then the dependent', async () => {
      const dep = await enqueue(note('the note'))
      await enqueue({ ...note('its photo'), dependsOn: dep.id })
      const fetchImpl = mockFetch(() => ({ status: 200 }))

      const summary = await drain({ fetchImpl, now: clock.now })
      expect(summary.sent).toBe(2)
      expect((await counts()).total).toBe(0)
    })

    it('fails the dependent when its dependency fails', async () => {
      const dep = await enqueue(note('the note'))
      const child = await enqueue({ ...note('its photo'), dependsOn: dep.id })
      const fetchImpl = mockFetch(url => (url.endsWith('/notes') ? { status: 400, body: { error: 'nope' } } : { status: 200 }))

      const summary = await drain({ fetchImpl, now: clock.now })
      expect(summary.failed).toBe(2) // dep failed, child blocked-failed
      const c = await getOutbox(child.id)
      expect(c?.status).toBe('failed')
      expect(c?.lastError).toMatch(/linked action failed/i)
    })
  })

  it('does nothing when offline', async () => {
    await enqueue(note('later'))
    // @ts-expect-error minimal navigator stub for the offline check
    globalThis.navigator = { onLine: false }
    const fetchImpl = mockFetch(() => ({ status: 200 }))

    const summary = await drain({ fetchImpl, now: clock.now })
    expect(summary.ranOffline).toBe(true)
    expect(fetchImpl.calls).toHaveLength(0)
    expect((await counts()).total).toBe(1)
  })

  it('retryFailed requeues every failed record', async () => {
    const rec = await enqueue(note('bad'))
    const failing = mockFetch(() => ({ status: 400, body: { error: 'x' } }))
    await drain({ fetchImpl: failing, now: clock.now })
    expect((await getOutbox(rec.id))?.status).toBe('failed')

    const requeued = await retryFailed()
    expect(requeued).toBe(1)
    const after = await getOutbox(rec.id)
    expect(after?.status).toBe('queued')
    expect(after?.lastError).toBeUndefined()
  })
})
