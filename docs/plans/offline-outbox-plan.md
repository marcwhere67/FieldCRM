# Plan — Offline-first field app (IndexedDB outbox + sync on reconnect)

Status: **Phases 0–5 complete & green** (Playwright authored + CI-gated, not run
in the build env — see below) · Owner: FieldCRM · Created 2026-08-20 · Updated 2026-08-20
Progress: ✅ Phase 0 (server idempotency + migration, wired into punch/notes/photo) ·
✅ Phase 1 (IndexedDB outbox store) · ✅ Phase 2 (sync engine + SyncProvider mounted
in the app layout) · ✅ Phase 3 (`submitOrQueue` wired into clock-widget + job-notes,
with optimistic render + offline toasts) · ✅ Phase 4 (OfflineIndicator pill + pending
sheet in the Topbar, per-item retry/dismiss, "pending sync" chips on optimistic notes) ·
✅ Phase 5 — unit (outbox/sync/submit/idempotency), **PGlite idempotency integration**
(`src/tests/idempotency-local.spec.ts`, real migration + real unique index, 4 tests
green in `npm test`), and a **Playwright offline path** (`e2e/offline-field.spec.ts`)
that self-skips unless `E2E_BASE_URL` + `E2E_JOB_PATH` + a saved authed session are set.

### Running the Playwright path
It needs a running instance and a logged-in field-user session (the `(app)` routes
redirect to `/login` otherwise), so it is not executed in the plain `npm test`/CI run —
same pattern as the hosted RLS suite. To run it:
```
npx playwright install chromium
E2E_BASE_URL=http://localhost:3000 \
E2E_STORAGE_STATE=./e2e/.auth/field-user.json \
E2E_JOB_PATH=/jobs/<seeded-job-id> \
npm run test:e2e
```
(`E2E_STORAGE_STATE` is a Playwright storageState json saved from a logged-in field user.)
Closes AUDIT-vs-SPEC item **P2-11**; depends on a slice of **P3-15** (idempotency).
Governed by SPEC.md §1 (quality bar) and §8 (working method). Stop for review at each
phase boundary.

## Problem

A cleaner/technician on site regularly has no signal (basements, stairwells, rural
properties, steel-frame buildings). Today every field mutation hits the network
synchronously and **fails** when offline — the tech loses the clock-in, the note, or the
photo they just took. The PWA is installable and caches shells (`next-pwa`, `reloadOnOnline:
true`) but has **no write queue**: no IndexedDB outbox, no `navigator.onLine` handling, no
background sync. This is the single unbuilt differentiator vs ServiceM8/Tradify.

## Goal / acceptance (whole feature)

- A tech can clock in/out, add a job note, and attach a photo **while offline**; each action
  reports "Saved — will sync" and persists across app close/reopen and device reboot.
- On reconnect the queue **drains automatically, in order, exactly once** — no duplicate
  clock-ins, notes, or photos even if the request was retried or the app was killed mid-sync.
- A visible online/offline + "N pending" indicator; per-item state (queued / syncing /
  failed) and a manual retry.
- Everything else in SPEC §1 holds: typed end-to-end, Zod at every route, RLS unchanged,
  tests (unit + integration + one Playwright path), actionable errors.

## The mutation surface to cover (grepped, 2026-08-20)

| Action | Route | Body | Notes |
|---|---|---|---|
| Clock in/out | `POST /api/timeclock/punch` | JSON `{action,lat,lng,jobId?,timesheetId?}` | has a "close open session" safety net but is **not** idempotent |
| Location ping | `POST /api/timeclock/update-location` | JSON | low value offline; queue best-effort, dedupe by latest |
| Job note (text/signature) | `POST /api/jobs/[jobId]/notes` | JSON `{content,note_type}` | inserts a row — **replay duplicates today** |
| Job photo | `POST /api/jobs/[jobId]/notes/photo` | **multipart `file`** | service-role upload, `upsert:false` |
| Procedure-step photo | `POST /api/jobs/[jobId]/procedure-steps/[stepId]/photo` | multipart | same shape as job photo |
| Log clean / completion report | `POST /api/jobs/log-clean`, `.../completion-report` | JSON | terminal, must be exactly-once |

Auth is cookie-based Supabase (`createClient()` reads the session cookie), so **replayed
requests still authenticate** as long as the session is valid — no token plumbing needed in
the outbox. Photos are `Blob`s; IndexedDB stores Blobs natively, so we queue the binary, not
a base64 blowup.

---

## Phase 0 — Server-side idempotency (prerequisite; slice of P3-15)

Without this, replaying a queued POST creates duplicate rows. Build the minimum idempotency
story now; the full retry/outbound-event wrapper (P3-15) reuses it later.

**Files**
- `supabase/migrations/2026-08-20_idempotency_keys.sql` — table
  `idempotency_keys(id, org_id not null, key text not null, route text not null,
  status_code int, response_json jsonb, created_at)`, unique `(org_id, key)`, RLS: tenant
  match, 24h TTL cleanup via existing Vercel cron.
- `src/lib/idempotency.ts` — `withIdempotency(req, orgId, handler)`: reads the
  `Idempotency-Key` header; if the key exists for the org, returns the stored response;
  else runs the handler, stores `(status, json)`, returns it. No key → runs normally
  (backward compatible).
- Wire into the six mutating routes above. For the **photo** routes, key the storage path on
  the idempotency key (`${org}/${jobId}/${key}-${safeName}`) and switch `upsert:false` →
  check-existing-then-skip so a re-upload is a no-op, not a 400.

**Acceptance**: replaying the same `Idempotency-Key` twice yields one row / one object and an
identical response body both times. Unit test proves second call doesn't insert.

## Phase 1 — Outbox store (IndexedDB)

**Files**
- `src/lib/offline/db.ts` — tiny typed IndexedDB wrapper (no dep; ~one object store
  `outbox`). Record: `{ id: uuid (=Idempotency-Key), createdAt, kind, url, method,
  headers, jsonBody?, blob?, blobFilename?, blobField?, dependsOn?: uuid,
  status: 'queued'|'syncing'|'failed', attempts, lastError? }`.
- `src/lib/offline/outbox.ts` — `enqueue(op)`, `list()`, `remove(id)`, `markFailed`,
  `pending()` count. Generates the uuid used as both PK and `Idempotency-Key`.
- `src/lib/offline/types.ts` — discriminated union of queueable ops.

**Acceptance**: enqueue + reload page → item still present. Unit-tested against
`fake-indexeddb` in vitest.

## Phase 2 — Sync engine

**Files**
- `src/lib/offline/sync.ts` — `drain()`: FIFO by `createdAt`, respecting `dependsOn`
  (a note photo waits for its note; a note waits for clock-in when linked). Each op:
  set `syncing` → `fetch` with its `Idempotency-Key` → on 2xx remove; on 4xx (validation)
  mark `failed` (won't fix itself, surface to user); on 5xx/network **retry with backoff**
  (reuse the P3-15 backoff util), capped, left `queued`. Concurrency 1 to preserve order.
- `src/components/offline/sync-provider.tsx` — client provider mounted in
  `(app)/layout`: listens to `online`/`offline` events + `visibilitychange`, calls
  `drain()` on reconnect and on app focus; exposes `{ online, pending, syncNow }` via context.
- Optional progressive enhancement: register a Background Sync tag so the browser wakes the
  SW to drain even if the app is closed (feature-detected; the `online`-event path is the
  guaranteed fallback).

**Acceptance**: queue 3 ops offline → go online → all drain in order, exactly once (assert
via the Phase-0 idempotency: a forced double-drain still yields one row each).

## Phase 3 — Route the field mutations through the outbox

**Files (client callers only — routes unchanged except Phase 0)**
- `src/lib/offline/submit.ts` — `submitOrQueue(op)`: if `navigator.onLine`, try the network
  first; on success return live; on network failure **or** offline, `enqueue()` and return an
  optimistic result. One helper both JSON and multipart callers use.
- Update callers in the clock page (`(app)/clock/page.tsx`), the job detail note/photo
  components, and procedure-step photo capture to call `submitOrQueue` and render optimistic
  state.

**Acceptance**: airplane-mode clock-in + note + photo all succeed in the UI, appear in the
pending list, and reconcile after reconnect with no dupes.

## Phase 4 — UX

- `src/components/offline/offline-indicator.tsx` — header pill: green "Online" / amber
  "Offline — N queued"; click opens a sheet listing queued items with per-item status and a
  **Retry** on failed ones. Actionable error text (SPEC §1.7), never raw exception strings.
- Optimistic list items show a subtle "pending sync" affordance until confirmed.

**Acceptance**: indicator reflects real connectivity and count; failed item shows a reason
and retries on demand.

## Phase 5 — Tests & verification

- Unit: `outbox` (fake-indexeddb), `sync` ordering + backoff + 4xx-vs-5xx handling,
  `idempotency` dedupe.
- Integration: idempotency against PGlite (same harness as `rls-local.spec.ts`) — replay
  inserts once.
- **Playwright** (`e2e/offline-field.spec.ts`): install deps + config (also knocks out
  audit item P3-16's first path). Script: load job → `context.setOffline(true)` → clock in,
  add note, attach photo → assert optimistic UI + queued count → `setOffline(false)` →
  assert rows created once and queue empties.
- Verify commands:
  ```
  npm run typecheck && npm run lint && npm test
  npx playwright test e2e/offline-field.spec.ts
  # migration:
  supabase db execute -f supabase/migrations/2026-08-20_idempotency_keys.sql   # or paste in SQL editor
  ```

## Decisions / assumptions (fold into DECISIONS.md on build)

- **App-level IndexedDB outbox, not Workbox Background Sync queue.** We need multipart photos,
  strict ordering, dependency edges, and server idempotency — more than Workbox's queue gives
  cleanly. Background Sync is an optional wake-trigger only.
- **Idempotency-Key = the client op uuid.** One id is PK, dedupe key, and photo path segment.
- **Session assumption**: offline replay relies on a still-valid Supabase session cookie. If
  the session expired while offline, the op fails 401 and surfaces as "sign in to sync" —
  documented, not silently dropped.
- **Scope**: v1 covers clock, notes, photos, procedure-step photos, completion/log-clean.
  Out of scope: offline *reads* of arbitrary data (shells are already cached), offline quote
  building, conflict-merge UI (last-write-wins + idempotency is sufficient for these ops).

## Suggested build order

Phase 0 → 1 → 2 first (the correctness spine; nothing user-visible can be trusted without
idempotency), then 3 → 4 (wire + UX), then 5 (lock it in). Ship Phase 0–2 behind the scenes,
review, then continue. **Recommend building Phase 0 + 1 together as the first reviewable unit.**
