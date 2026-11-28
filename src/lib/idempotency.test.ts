import { describe, it, expect, beforeEach } from 'vitest'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { withIdempotency, idempotencyKey } from './idempotency'

// --- Minimal in-memory stand-in for the idempotency_keys table -------------
// Implements just the query chains withIdempotency uses, and enforces the
// unique (org_id, key) constraint the same way Postgres does (error 23505).
interface Row {
  id: string
  org_id: string
  key: string
  route: string
  status_code: number | null
  response_json: unknown
}

function makeSupabase() {
  const rows: Row[] = []
  let seq = 0

  const api = {
    _rows: rows,
    from(table: string) {
      if (table !== 'idempotency_keys') throw new Error(`unexpected table ${table}`)
      return {
        insert(values: { org_id: string; key: string; route: string }) {
          return {
            select() {
              return {
                async single() {
                  const clash = rows.find(r => r.org_id === values.org_id && r.key === values.key)
                  if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } }
                  const row: Row = { id: `id-${++seq}`, status_code: null, response_json: null, ...values }
                  rows.push(row)
                  return { data: { id: row.id }, error: null }
                },
              }
            },
          }
        },
        select(_cols: string) {
          const filters: Partial<Row> = {}
          const chain = {
            eq(col: keyof Row, val: unknown) {
              ;(filters as Record<string, unknown>)[col as string] = val
              return chain
            },
            async single() {
              const row = rows.find(r => Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v))
              return row ? { data: row, error: null } : { data: null, error: { code: 'PGRST116' } }
            },
          }
          return chain
        },
        update(patch: Partial<Row>) {
          return {
            async eq(col: keyof Row, val: unknown) {
              const row = rows.find(r => (r as unknown as Record<string, unknown>)[col as string] === val)
              if (row) Object.assign(row, patch)
              return { data: null, error: null }
            },
          }
        },
        delete() {
          return {
            async eq(col: keyof Row, val: unknown) {
              const i = rows.findIndex(r => (r as unknown as Record<string, unknown>)[col as string] === val)
              if (i >= 0) rows.splice(i, 1)
              return { data: null, error: null }
            },
          }
        },
      }
    },
  }
  return api as unknown as SupabaseClient & { _rows: Row[] }
}

function reqWithKey(key: string | null): Request {
  return new Request('http://x/api', { headers: key ? { 'Idempotency-Key': key } : {} })
}

const ctx = (supabase: SupabaseClient) => ({ supabase, orgId: 'org-1', route: 'test/route' })

describe('idempotencyKey', () => {
  it('reads and trims the header, null when absent/blank', () => {
    expect(idempotencyKey(reqWithKey('  abc '))).toBe('abc')
    expect(idempotencyKey(reqWithKey(null))).toBeNull()
    expect(idempotencyKey(reqWithKey('   '))).toBeNull()
  })
})

describe('withIdempotency', () => {
  let supabase: SupabaseClient & { _rows: Row[] }
  beforeEach(() => { supabase = makeSupabase() })

  it('runs the handler once when no key is present (backward compatible)', async () => {
    let calls = 0
    const run = async () => { calls++; return NextResponse.json({ ok: true }) }
    await withIdempotency(reqWithKey(null), ctx(supabase), run)
    await withIdempotency(reqWithKey(null), ctx(supabase), run)
    expect(calls).toBe(2)
    expect(supabase._rows).toHaveLength(0)
  })

  it('runs once and replays the stored response on a duplicate key', async () => {
    let calls = 0
    const run = async () => { calls++; return NextResponse.json({ id: 'note-1' }, { status: 201 }) }

    const first = await withIdempotency(reqWithKey('k1'), ctx(supabase), run)
    const second = await withIdempotency(reqWithKey('k1'), ctx(supabase), run)

    expect(calls).toBe(1) // handler ran exactly once
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(await first.json()).toEqual({ id: 'note-1' })
    expect(await second.json()).toEqual({ id: 'note-1' }) // identical body on replay
    expect(supabase._rows).toHaveLength(1)
  })

  it('releases the claim on a 5xx so a retry re-runs', async () => {
    let calls = 0
    const flaky = async () => {
      calls++
      return calls === 1
        ? NextResponse.json({ error: 'boom' }, { status: 500 })
        : NextResponse.json({ id: 'note-2' }, { status: 201 })
    }

    const first = await withIdempotency(reqWithKey('k2'), ctx(supabase), flaky)
    expect(first.status).toBe(500)
    expect(supabase._rows).toHaveLength(0) // claim released

    const retry = await withIdempotency(reqWithKey('k2'), ctx(supabase), flaky)
    expect(calls).toBe(2)
    expect(retry.status).toBe(201)
    expect(await retry.json()).toEqual({ id: 'note-2' })
  })

  it('releases the claim when the handler throws', async () => {
    const boom = async (): Promise<NextResponse> => { throw new Error('kaboom') }
    await expect(withIdempotency(reqWithKey('k3'), ctx(supabase), boom)).rejects.toThrow('kaboom')
    expect(supabase._rows).toHaveLength(0)
  })

  it('persists and replays a deterministic 4xx', async () => {
    let calls = 0
    const rejects = async () => { calls++; return NextResponse.json({ error: 'bad input' }, { status: 400 }) }
    const a = await withIdempotency(reqWithKey('k4'), ctx(supabase), rejects)
    const b = await withIdempotency(reqWithKey('k4'), ctx(supabase), rejects)
    expect(calls).toBe(1)
    expect(a.status).toBe(400)
    expect(b.status).toBe(400)
  })
})
