import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { submitOrQueue, SubmitError } from './submit'
import { counts, listOutbox, clearOutbox } from './outbox'
import type { OutboxDraft } from './types'

const noteDraft = (label: string): OutboxDraft => ({
  kind: 'note', label, url: '/api/jobs/j1/notes', method: 'POST',
  jsonBody: { content: label, note_type: 'text' },
})

function stubFetch(reply: { status?: number; body?: unknown } | (() => never)) {
  const fn = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
    if (typeof reply === 'function') reply()
    const r = reply as { status?: number; body?: unknown }
    return new Response(JSON.stringify(r.body ?? {}), {
      status: r.status ?? 200, headers: { 'Content-Type': 'application/json' },
    })
  })
  // vi.stubGlobal uses a configurable defineProperty, so it can override the
  // getter-only built-ins (navigator, fetch) that plain assignment can't.
  vi.stubGlobal('fetch', fn)
  return fn
}

function setOnline(online: boolean) {
  vi.stubGlobal('navigator', { onLine: online })
}

describe('submitOrQueue', () => {
  beforeEach(async () => { await clearOutbox(); setOnline(true) })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('completes live on 2xx and does not queue', async () => {
    stubFetch({ status: 201, body: { id: 'note-1' } })
    const result = await submitOrQueue(noteDraft('hi'))
    expect(result.queued).toBe(false)
    expect(result.data).toEqual({ id: 'note-1' })
    expect((await counts()).total).toBe(0)
  })

  it('sends an Idempotency-Key on the live attempt', async () => {
    const fetchMock = stubFetch({ status: 200 })
    await submitOrQueue(noteDraft('hi'))
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(/[0-9a-f-]{36}/)
  })

  it('queues immediately when offline without calling fetch', async () => {
    setOnline(false)
    const fetchMock = stubFetch({ status: 200 })
    const result = await submitOrQueue(noteDraft('later'))
    expect(result.queued).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
    expect((await counts()).total).toBe(1)
  })

  it('queues when the network throws mid-flight', async () => {
    stubFetch(() => { throw new Error('network down') })
    const result = await submitOrQueue(noteDraft('dropped'))
    expect(result.queued).toBe(true)
    expect((await counts()).total).toBe(1)
  })

  it('queues on a transient 5xx for the outbox to retry', async () => {
    stubFetch({ status: 503 })
    const result = await submitOrQueue(noteDraft('flaky'))
    expect(result.queued).toBe(true)
    expect((await counts()).total).toBe(1)
  })

  it('throws SubmitError on a deterministic 4xx and does not queue', async () => {
    stubFetch({ status: 400, body: { error: 'content: too short' } })
    await expect(submitOrQueue(noteDraft('bad'))).rejects.toThrow(SubmitError)
    await expect(submitOrQueue(noteDraft('bad'))).rejects.toThrow('content: too short')
    expect((await counts()).total).toBe(0)
  })

  it('reuses one idempotency key for the live attempt and the queued fallback', async () => {
    const fetchMock = stubFetch({ status: 503 })
    await submitOrQueue(noteDraft('same-key'))
    const sentKey = ((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>)['Idempotency-Key']
    const [queued] = await listOutbox()
    expect(queued.id).toBe(sentKey)
  })
})
