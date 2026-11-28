/**
 * Idempotency integration gate — LOCAL, zero-setup (AUDIT-vs-SPEC P2-11 / P3-15).
 *
 * Loads the REAL migration (supabase/migrations/2026-08-20_idempotency_keys.sql)
 * into a real Postgres — PGlite (WASM), in-process — and drives `withIdempotency`
 * against it through a thin adapter that speaks the same query-builder surface as
 * supabase-js. Unlike the unit test (which hand-simulates the 23505 conflict),
 * this proves the migration's actual unique (org_id, key) index produces the
 * conflict the exactly-once guarantee depends on. No Docker, no cloud, no secrets.
 *
 * PGlite's default connection is the table owner, so RLS is bypassed here — this
 * gate is about the constraint + the claim/finalise/replay/release flow, while
 * tenant isolation is proven separately in rls-local.spec.ts.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { NextResponse } from 'next/server'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { withIdempotency } from '@/lib/idempotency'

// --- PGlite-backed supabase-js stand-in (only what withIdempotency calls) ----
// Binds JS objects as JSON so the jsonb `response_json` column round-trips.
function bind(v: unknown): unknown {
  return v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v
}

function uniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string }
  return e?.code === '23505' || /duplicate key|unique constraint/i.test(e?.message ?? '')
}

function adapter(db: PGlite): SupabaseClient {
  const api = {
    from(table: string) {
      return {
        insert(values: Record<string, unknown>) {
          const cols = Object.keys(values)
          const sql = `insert into ${table} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning id`
          const exec = async () => {
            try {
              const r = await db.query<{ id: string }>(sql, cols.map(c => bind(values[c])))
              return { data: r.rows[0], error: null }
            } catch (err) {
              return { data: null, error: { code: uniqueViolation(err) ? '23505' : 'XXXXX' } }
            }
          }
          return { select: () => ({ single: exec }) }
        },
        select(cols: string) {
          const conds: [string, unknown][] = []
          const chain = {
            eq(col: string, val: unknown) { conds.push([col, val]); return chain },
            async single() {
              const where = conds.map(([c], i) => `${c} = $${i + 1}`).join(' and ')
              const sql = `select ${cols} from ${table}${where ? ` where ${where}` : ''} limit 1`
              const r = await db.query<Record<string, unknown>>(sql, conds.map(([, v]) => bind(v)))
              return r.rows[0] ? { data: r.rows[0], error: null } : { data: null, error: { code: 'PGRST116' } }
            },
          }
          return chain
        },
        update(patch: Record<string, unknown>) {
          const cols = Object.keys(patch)
          return {
            async eq(col: string, val: unknown) {
              const setSql = cols.map((c, i) => `${c} = $${i + 1}`).join(', ')
              await db.query(`update ${table} set ${setSql} where ${col} = $${cols.length + 1}`,
                [...cols.map(c => bind(patch[c])), val])
              return { error: null }
            },
          }
        },
        delete() {
          return {
            async eq(col: string, val: unknown) {
              await db.query(`delete from ${table} where ${col} = $1`, [val])
              return { error: null }
            },
          }
        },
      }
    },
  }
  return api as unknown as SupabaseClient
}

// schema.sql's SECURITY DEFINER helpers reference auth.uid(); provide the same
// minimal auth stubs rls-local.spec.ts uses so the schema loads.
const AUTH_PRELUDE = `
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('app.current_user_id', true), '')::uuid
$$;
`

const reqWithKey = (key: string) => new Request('http://x/api', { headers: { 'Idempotency-Key': key } })

let db: PGlite
let supabase: SupabaseClient
let orgId = ''

async function rowCount(): Promise<number> {
  const r = await db.query<{ n: number }>(`select count(*)::int as n from idempotency_keys`)
  return r.rows[0].n
}

describe('idempotency against real Postgres (local PGlite)', () => {
  beforeAll(async () => {
    db = new PGlite()
    const schema = readFileSync('supabase/schema.sql', 'utf8').replace(/create extension[^;]*uuid-ossp[^;]*;/gi, '')
    const migration = readFileSync('supabase/migrations/2026-08-20_idempotency_keys.sql', 'utf8')
    await db.exec(AUTH_PRELUDE) // auth.uid() stub the schema's helpers reference
    await db.exec(schema)      // provides organisations (FK target) + auth_user_org_id()
    await db.exec(migration)   // the table + real unique (org_id, key) index under test
    orgId = (await db.query<{ id: string }>(`insert into organisations (name) values ('Org') returning id`)).rows[0].id
    supabase = adapter(db)
  }, 120_000) // PGlite boot + full schema load can exceed the 10s default under parallel load
  afterAll(async () => { await db.close() })
  beforeEach(async () => { await db.exec(`delete from idempotency_keys`) })

  const ctx = () => ({ supabase, orgId, route: 'test/route' })

  it('runs the handler once and replays the stored response on the real unique index', async () => {
    let calls = 0
    const handler = async () => { calls++; return NextResponse.json({ id: 'note-1' }, { status: 201 }) }

    const first = await withIdempotency(reqWithKey('k1'), ctx(), handler)
    const second = await withIdempotency(reqWithKey('k1'), ctx(), handler)

    expect(calls).toBe(1)
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(await second.json()).toEqual({ id: 'note-1' }) // replayed from jsonb
    expect(await rowCount()).toBe(1) // one claim, deduped by the DB constraint
  })

  it('persists status_code + response_json to the row', async () => {
    await withIdempotency(reqWithKey('k2'), ctx(), async () => NextResponse.json({ ok: true }, { status: 200 }))
    const row = (await db.query<{ status_code: number; response_json: unknown }>(
      `select status_code, response_json from idempotency_keys where key = 'k2'`,
    )).rows[0]
    expect(row.status_code).toBe(200)
    expect(row.response_json).toEqual({ ok: true })
  })

  it('releases the claim on a 5xx so a retry re-runs and then finalises', async () => {
    let calls = 0
    const flaky = async () => {
      calls++
      return calls === 1
        ? NextResponse.json({ error: 'boom' }, { status: 500 })
        : NextResponse.json({ id: 'note-2' }, { status: 201 })
    }
    const first = await withIdempotency(reqWithKey('k3'), ctx(), flaky)
    expect(first.status).toBe(500)
    expect(await rowCount()).toBe(0) // released — no lingering claim to block retry

    const retry = await withIdempotency(reqWithKey('k3'), ctx(), flaky)
    expect(calls).toBe(2)
    expect(retry.status).toBe(201)
    expect(await rowCount()).toBe(1)
  })

  it('returns 409 while an original claim is still in flight (not yet finalised)', async () => {
    // Simulate a claim written by a first request that hasn't finished.
    await db.query(`insert into idempotency_keys (org_id, key, route) values ($1, 'k4', 'test/route')`, [orgId])
    let calls = 0
    const res = await withIdempotency(reqWithKey('k4'), ctx(), async () => { calls++; return NextResponse.json({}, { status: 200 }) })
    expect(res.status).toBe(409)
    expect(calls).toBe(0) // must not run the mutation a second time
  })
})
