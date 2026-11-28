import 'fake-indexeddb/auto'
import { describe, it, expect, beforeEach } from 'vitest'
import {
  enqueue,
  listOutbox,
  getOutbox,
  counts,
  updateOutbox,
  setStatus,
  removeOutbox,
  clearOutbox,
} from './outbox'
import type { OutboxDraft } from './types'

const noteDraft = (label: string): OutboxDraft => ({
  kind: 'note',
  label,
  url: '/api/jobs/j1/notes',
  method: 'POST',
  jsonBody: { content: label, note_type: 'text' },
})

describe('offline outbox store', () => {
  beforeEach(async () => {
    await clearOutbox()
  })

  it('enqueues a record with generated id + defaults', async () => {
    const rec = await enqueue(noteDraft('first'))
    expect(rec.id).toMatch(/[0-9a-f-]{36}/)
    expect(rec.status).toBe('queued')
    expect(rec.attempts).toBe(0)
    expect(typeof rec.createdAt).toBe('number')
  })

  it('persists across a fresh read (survives reload)', async () => {
    const rec = await enqueue(noteDraft('persist me'))
    const readBack = await getOutbox(rec.id)
    expect(readBack?.label).toBe('persist me')
    expect(readBack?.jsonBody).toEqual({ content: 'persist me', note_type: 'text' })
  })

  it('lists records oldest-first (FIFO drain order)', async () => {
    // enqueue stamps createdAt itself; override to distinct times to assert ordering
    const a = await enqueue(noteDraft('a'))
    await updateOutbox(a.id, { createdAt: 1000 })
    const b = await enqueue(noteDraft('b'))
    await updateOutbox(b.id, { createdAt: 2000 })
    const c = await enqueue(noteDraft('c'))
    await updateOutbox(c.id, { createdAt: 500 })

    const ordered = (await listOutbox()).map(r => r.label)
    expect(ordered).toEqual(['c', 'a', 'b'])
  })

  it('stores a Blob for photo uploads intact', async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
    const rec = await enqueue({
      kind: 'photo',
      label: 'Photo · Job 1',
      url: '/api/jobs/j1/notes/photo',
      method: 'POST',
      blob,
      blobField: 'file',
      blobFilename: 'before.jpg',
    })
    const readBack = await getOutbox(rec.id)
    expect(readBack?.blob).toBeInstanceOf(Blob)
    expect(readBack?.blob?.type).toBe('image/jpeg')
    expect(await readBack?.blob?.arrayBuffer().then(b => new Uint8Array(b))).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    )
  })

  it('tracks counts by status', async () => {
    const a = await enqueue(noteDraft('a'))
    const b = await enqueue(noteDraft('b'))
    await enqueue(noteDraft('c'))
    await setStatus(a.id, 'syncing')
    await setStatus(b.id, 'failed')

    expect(await counts()).toEqual({ queued: 1, syncing: 1, failed: 1, total: 3 })
  })

  it('merges patches without losing other fields', async () => {
    const rec = await enqueue(noteDraft('patch me'))
    const updated = await updateOutbox(rec.id, { attempts: 2, lastError: 'network', status: 'queued' })
    expect(updated?.attempts).toBe(2)
    expect(updated?.lastError).toBe('network')
    expect(updated?.label).toBe('patch me') // untouched
  })

  it('removes a record on confirmed sync', async () => {
    const rec = await enqueue(noteDraft('done'))
    await removeOutbox(rec.id)
    expect(await getOutbox(rec.id)).toBeUndefined()
    expect((await counts()).total).toBe(0)
  })

  it('updateOutbox returns undefined for a missing record', async () => {
    expect(await updateOutbox('nope', { attempts: 1 })).toBeUndefined()
  })
})
