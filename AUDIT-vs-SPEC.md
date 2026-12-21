# FieldCRM vs SPEC.md — gap audit (refreshed 2026-08-20)

Method: read the actual tree — **106 API routes, 49 pages, 23 tables in
`supabase/schema.sql`** (plus tables added by later migrations: `quote_events`,
portal, catalogue, suppliers, agreements, HR), **42 migrations, 23 test files**.
Every claim below is grepped, not remembered. Supersedes the 2026-07-31 audit.

**Overall: ~70% of the spec (up from ~55%).** The P0 engineering bar and most of the
P1 Australian moat landed. Now strong on lifecycle, modules, validation, and AU
compliance. Remaining gaps cluster in three places: the **cents/enum/audit_log data-model
debt**, the **offline field app**, and **SaaS-productisation** (Google sign-in, platform
billing, Resend, self-serve onboarding).

Since the last audit (highlights): Zod coverage 23→**69 routes**; tests 5→**23 files**;
ABN validator, tax-invoice compliance validator, phone E.164, Xero/MYOB/BAS export all
**shipped**; **speed-to-lead** and **quote-intelligence 2nd-open alert** shipped;
**client portal rebuilt and re-enabled**; **campaign send is now real** (was a no-op).

---

## A. Quality bar — 8 rules

| # | Rule | Status | Evidence |
|---|---|---|---|
| 1 | No `any` / `@ts-ignore` | 🟡 near | 13 `any`, **0 ts-ignore** |
| 2 | Zod on every mutation | 🟢 **~65%** | **69 of 106 routes** use `parseBody`/zod (was 23/99). Only **2 routes** still parse raw `.json()` without it. Pattern fixed; remainder mechanical |
| 3 | RLS per tenant | 🟢 done | `org_id` on every business table, role-tiered policies |
| 4 | Money in cents | 🔴 no | still `numeric(12,2)` dollars (15 columns); **0 `_cents` columns** |
| 4b | timestamptz UTC → Melbourne | 🟢 done | `format.ts` Intl-pinned, DST-correct, tested |
| 5 | Paginated + indexed | 🟡 partial | indexed; lists still use a 500-row safety cap, not true paging |
| 6 | Retrying/idempotent external clients | 🔴 no | Gmail/Twilio/Anthropic still called raw. No shared retry/backoff wrapper, no outbound-event table. (Payment idempotency migration is the one exception) |
| 7 | Actionable errors | 🟡 partial | `monitor.ts`/`error_events` + `friendlyDbError` good; some swallowed catches remain |
| 8 | Unit + RLS-integration + Playwright | 🟡 ~60% | **23 test files** inc. RLS-local (PGlite, 85 assertions) + hosted RLS (84) + validation suites (abn/phone/tax-invoice/contact/job/common) + export + speed-to-lead. **Still 0 Playwright, no e2e happy-path** |

## B. Stack

| Spec | Reality |
|---|---|
| Next 14+ App Router, TS strict | 🟢 Next 16.2.9, RSC-first |
| Supabase + RLS | 🟢 |
| pg_cron / Edge Functions / durable queue | 🟡 Vercel cron + `automation_queue` (resumable). No Edge Functions, no pgvector |
| Auth: email + magic link + Google | 🟡 password + magic link; **still no Google sign-in** |
| **Stripe** | 🔴 deliberately removed — bank transfer only. Down to **8 stale refs**, now confined to invoice-PDF/portal display context (not live payment code) |
| Twilio | 🟡 wired (webhook, SMS in automation-engine, signature validation, phone normalisation) but not live |
| **Resend** | 🔴 still personal Gmail OAuth send (`lib/gmail.ts` + org-mailer). Junk-folder risk + ~500/day cap. Now also the transport for **campaign sends** — so the cap bites harder |
| **Google Maps (Places/Distance Matrix)** | 🔴 absent — Leaflet/OSM only. No travel-time slotting, no AU-restricted autocomplete (deliberate: zero API cost) |
| Anthropic server-side | 🟢 `lib/anthropic.ts`, AI routes |
| Tailwind + shadcn | 🟢 |

## C. Australian moat — was the biggest gap, now mostly closed

| Requirement | Status |
|---|---|
| AUD, cents integers | 🔴 still dollars as `numeric` |
| GST 10%, `tax_treatment` enum per line | 🔴 still free `tax_rate` numeric; **no `gst_free`/`input_taxed` treatment enum**, no documented rounding rule |
| **ABN modulus-89 validation** | 🟢 **done** — `lib/validation/abn.ts` (12 tests, rejects one-digit-off), wired into `settings/org` |
| **Tax invoice compliance validator** | 🟢 **done** — `lib/validation/tax-invoice.ts` (15 tests). Blocks non-compliant GST sends >$82.50, requires buyer identity ≥$1,000, wired into `invoices/[id]/send` (422 + `blockingIssues`) |
| Melbourne/DST | 🟢 done and tested |
| **Phone E.164 normalisation** | 🟢 **done** — `lib/validation/phone.ts` (13 tests), wired into `pipeline/lead` (strict) + public `intake` (lenient) |
| **AU address: state enum + postcode validation** | 🔴 primitives exist (`zAuState`/`zPostcode`) but **not enforced on any address write**; intake still stores a single address string |
| **Public holidays table** | 🔴 none |
| **Xero/MYOB export + BAS summary** | 🟢 **done** — `lib/export/accounting.ts` + `GET /api/export?type=xero-invoices\|myob-invoices\|bas`, 25 tests, injection-defused CSV, BAS reconciles (accrual, DECISIONS D-006). UI on Finances page |

## D. Data model conventions

| Convention | Status |
|---|---|
| tenant key on every table | 🟢 (`org_id`) |
| `created_at/updated_at` | 🟢 |
| `created_by` | 🔴 **0 in schema.sql** — not captured |
| **`deleted_at` soft delete** | 🔴 0 occurrences (only `contacts.archived_at`) |
| **Postgres enums for status** | 🔴 0 `CREATE TYPE` — all text + CHECK constraints |
| **`audit_log`** | 🔴 absent |
| Single shared pricing module | 🟡 `lib/money.ts` + DB triggers authoritative, but not every PDF/email path routes through it |
| Indexes on FK/tenant | 🟢 |

## E. Modules present vs spec

🟢 Built: auth/roles, contacts+properties, intake→pipeline, price book (`products`),
quoting (builder, PDF, public accept, deposits, scope-of-work), scheduling, invoicing,
manual payments+receipts, automation engine (resumable), Gmail inbox, reviews,
reporting/finances, **job costing (shipped)**, recurring agreements, settings, admin hub,
timesheets/payroll, assets, suppliers, purchase orders, **client portal (rebuilt +
re-enabled: login/OTP, dashboard, quotes/invoices/jobs, PDF routes)**.

🟡 Partial: field app (PWA configured, GPS clock-in, photos, notes — **no offline queue**);
messaging (email + campaign send now **real via Gmail**, SMS via automation-engine but not
live; capped by Gmail send limit); reviews (no negative-sentiment intercept, no timing engine).

🔴 Missing: platform/SaaS billing, self-serve onboarding, lead capture beyond the web form
(no Facebook Lead Ads, no call-tracking use), deals/quote_versions/checklists-as-modelled.

🟡 Insurer billing (TAC, SPEC §9): data layer shipped 2026-12-05 (migration, types,
validator, RLS coverage). No UI, no PDF template, no reminder exclusion in code yet.

## F. Differentiators

| Differentiator | Status |
|---|---|
| True job costing (margin/job) | 🟢 shipped |
| Compliance that just works | 🟢 **much improved** — ABN + tax-invoice validator + BAS/Xero/MYOB export shipped; cents + tax_treatment still owed |
| **Speed-to-lead metric on dashboard** | 🟢 **shipped** — `lib/speed-to-lead.ts` (tested), median lead→first-reply tile on dashboard |
| **Quote intelligence (2nd-open alert)** | 🟢 **shipped** — `quote_events` table + `lib/quote-events.ts`; logs every view w/ IP+UA, emails owner on 2nd+ open while status=sent, view count on quote detail |
| **Offline-first field app** | 🟢 **shipped** (2026-08-20) — IndexedDB outbox + sync engine (`src/lib/offline/*`), server idempotency (`idempotency_keys` + `src/lib/idempotency.ts`), `SyncProvider` + `OfflineIndicator`, wired into clock/notes/photos via `submitOrQueue`. Exactly-once proven by unit + PGlite integration tests; Playwright path authored (gated). Migration `2026-08-20_idempotency_keys.sql` awaiting apply |
| Zero-touch lead→cash | 🟡 chain works end-to-end; a few human keystrokes remain |
| Sub-second UI | ❓ never measured |

---

## Ranked plan to close the gap

**P0 — engineering bar — mostly done**
1. 🟢 Zod boundary — 69/106 routes. Finish the last ~37 (2 still raw-parse; rest are
   admin/ai/inbox/timeclock/team GET-ish handlers). Mechanical.
2. 🟢 RLS tenant-isolation gate — DONE and green in CI (PGlite, 85 assertions).
3. 🟢 CI — typecheck + lint ratchet + tests + isolation gate.

**P1 — AU moat — mostly done**
4. 🟢 ABN modulus-89 validator — DONE.
5. 🟢 Tax-invoice compliance validator — DONE.
6. 🔴 `tax_treatment` enum per line + documented rounding rule on the tax line. **Open.**
7. 🟡 Phone E.164 — DONE. AU **address** state-enum + postcode still not enforced on write. **Open.**
8. 🟢 Xero/MYOB CSV export + BAS GST summary — DONE.
8b. 🟡 **Insurer billing — TAC (SPEC §9). Phase 1 (data layer) DONE 2026-12-05,
    migration APPLIED to prod (`skzvczeflxiaifucrqgj`) 2026-12-05 and verified:
    0 TAC invoices, 4 `tac_items` policies, 3 new invoice columns, overdue index
    carries the `is_tac = false` predicate.**
    Opt-in `is_tac` flag on the existing invoice — client stays `contact_id`, TAC is a
    template constant, never a contact.
    Shipped: `supabase/migrations/2026-12-05_tac_insurer_billing.sql` — 3 provider
    columns on `organisations`; claim no./DOB/date-of-accident on `contacts`; `is_tac`,
    `tac_purchase_order`, `tac_snapshot` + a CHECK tying the TAC-only fields to the flag
    on `invoices`; `tac_items` library with role-tiered RLS (`tax_treatment` default
    `gst_free` per §3) and a unique `(org_id, code)`; `invoices_overdue_idx` rebuilt with
    an `is_tac = false` predicate so the Phase 2 reminder filter stays index-only.
    Also `src/lib/validation/tac.ts` (pre-send TAC required-field validator, mirroring
    `tax-invoice.ts`) + 24 tests; `zLineItem` extended with `tac_code`/`duration_hours`/
    `qty`/`service_date` (it strips unknown keys, so TAC line data would otherwise have
    been dropped silently); `tac_items` added to the gating RLS suite.
    **Phase 2a DONE 2026-12-05:** reminder exclusion live in
    `src/lib/overdue-reminders.ts`; the invoice send route hard-stops a TAC invoice so it
    can never be emailed to the injured client; send context loads the TAC fields;
    `src/lib/pdf/tac-invoice-pdf.tsx` renders the TAC template in TAC's section order
    (+13 tests on the line maths; render verified). Follow-up migration
    `2026-12-05b_bank_name.sql` adds `organisations.bank_name` — TAC requires it and
    bank_details.sql never had it. Applied to prod 2026-12-05.
    **Phase 2b DONE 2026-12-05:** `/api/invoices/[id]/pdf` branches to the TAC template
    on `is_tac`; the send route now emails the TAC's address (never the contact), blocks
    on a non-`tac.vic.gov.au` domain and on `validateTacInvoice`, and freezes
    `tac_snapshot` at send; Settings → Business gained a TAC Invoicing panel (provider
    name/type/Medicare stem, send-to address with a domain warning) plus Bank Name; the
    invoice editor gained a "Bill to TAC" switch, PO number and per-line item no. /
    date of service / hours; `src/lib/tac.ts` (+8 tests) resolves snapshot-over-contact.
    Migrations `2026-12-05b_bank_name.sql` and `2026-12-05c_tac_invoice_email.sql`
    APPLIED to prod 2026-12-05 and verified (both columns present on `organisations`).
    All three TAC migrations are now live; code and prod schema are in step.
    **Phase 2c (2026-12-06):** "Bill to TAC" + PO + per-line TAC fields added to the
    NEW invoice modal and `POST /api/invoices` too — previously TAC could only be set by
    creating an invoice and then editing it.
    **Phase 2d (2026-12-06):** contact edit form gained a "TAC claim" section
    (claim number, date of birth, date of accident) and `contactUpdateSchema` now
    accepts them — the columns and the validator existed since Phase 1 but nothing
    wrote to them, so the invoice always showed "not set". Review-and-send is now a
    permanent top-level button rather than draft-only.
    **Phase 2e (2026-12-06):** `tac_items` CRUD shipped as a "TAC item numbers" section
    on the **Catalogue** page — not Settings: it is a price-book-shaped list you edit as
    you learn TAC's codes, not set-and-forget config. `/api/tac-items` (+`/[id]`),
    manager-only writes, archive-not-delete (sent invoices cite the code), duplicate-code
    409. Invoice lines gained a datalist picker that fills description, rate and GST
    treatment from the library, so a rate cannot drift from the fee schedule by a typo.
    **Email layout (2026-12-06):** the TAC send built its own bare HTML and appended the
    business name as body text; it now uses `buildInvoiceEmail` — same branded shell,
    amount panel, bank block and signature as every other invoice email.
    **DOB (2026-12-06):** a missing client date of birth warns rather than blocks
    (Marc's call, recorded in SPEC §9) — TAC's own list names it as required.

    **Builder workflow (2026-12-06, migration APPLIED to prod):**
    `contacts.quote_email / invoice_email / cc_email` — optional per-document-type
    recipients, each falling back to `contacts.email`, resolved in `src/lib/recipients.ts`
    (+12 tests) and used by both send paths. The per-document service address is now shown
    under the client name in the quotes and invoices lists and appended to the email
    subject, so a builder's documents identify themselves. Address-picker wording changed
    from "Client's default address" to "Client's own address" vs "Another site" — the old
    label read as THE address, which is why changing a job's site meant editing the
    contact record.

    **Payment receipts (2026-12-20, no migration):** recording a payment on a TAC
    invoice emailed the receipt to `contacts.email` — the injured client, who paid
    nothing and whose claim number the receipt carries. `src/lib/receipts.ts`
    (+13 tests) is now the single recipient rule: TAC invoice → the org's
    `tac_invoice_email`, blocked outright if that is missing or not
    `@tac.vic.gov.au`, never falling back to the client; ordinary invoice → the
    contact, at the `invoice_email` override if they set one (previously the receipt
    ignored the override the invoice honoured). Used by `POST
    /api/invoices/[id]/payment`, `POST /api/payments/[id]/send` and
    `GET /api/payments/[id]/pdf`. `ReceiptPDF` gained an optional `tac` block —
    "Received from: Transport Accident Commission" plus client / claim number /
    purchase order rows, and no client address, phone or DOB. TAC-specific email
    prose (`defaultTacReceiptSubject` / `defaultTacReceiptMessage`, +6 tests): no
    greeting, no thanks for a payment the recipient's client did not make, and the
    review-request CTA suppressed. The resend route's blanket "contact has no email"
    rejection no longer blocks a TAC receipt — TAC clients often have no email at all.
    The Record Payment modal names the actual recipient and warns, in amber, when a
    TAC receipt cannot be sent because the address is unset or wrong-domain.

    **Open:** `overdue-reminders.ts` still has no test file (the `is_tac` exclusion is
    verified by reading plus the matching index predicate, not by a test). `is_tac` stays
    a boolean until a second insurer exists, at which point Settings → Business → TAC
    Invoicing should become a Payers tab. Interacts with P3-12 (cents): `tac_items.rate`
    is `numeric(12,2)` dollars like every other money column and moves with them.

**P2 — differentiators**
9. 🟢 Quote-intelligence 2nd-open alert — DONE.
10. 🟢 Speed-to-lead measurement + dashboard tile — DONE.
11. 🟢 **Offline queue in the field PWA** — DONE (IndexedDB outbox + drain-on-reconnect +
    server idempotency + indicator UI). See `docs/plans/offline-outbox-plan.md`.

**P3 — infrastructure debt**
12. 🔴 Cents migration (large, breaking — DB triggers, PDFs, money.ts, tests move together).
13. 🔴 Email off personal Gmail → Resend on a verified domain (fixes junk + the ~500/day
    cap, which now also throttles campaign sends).
14. 🔴 Postgres enums + `deleted_at` + `created_by` + `audit_log`.
15. 🔴 Retry/idempotency wrapper + outbound-event table for all external calls
    (Gmail/Twilio/Anthropic). **Prerequisite for a correct offline outbox — build the
    idempotency-key story here and reuse it in P2-11.**
16. 🟡 Playwright: first path landed (`e2e/offline-field.spec.ts`, offline field flow,
    gated on `E2E_BASE_URL` + authed session). Still owed: lead→quote→job→invoice→payment.

**P4 — productise beyond Salt Air (only if selling to other tradies)**
17. 🔴 Google sign-in. 18. 🔴 Platform/SaaS billing + subscription. 19. 🔴 Self-serve onboarding.

**Deliberate deviations (decided, keep — not gaps)**
- No Stripe: bank transfer only until a tenant asks. Remove the remaining 8 dead refs.
- Leaflet/OSM instead of Google Maps: zero API cost; revisit when travel-time routing is built.
- Salt Air is not GST-registered (tax=0), so GST work is future-proofing, not current billing.

---

## G. SPEC §10 — invoicing ergonomics (added 2026-12-21)

| § | Change | State |
|---|--------|-------|
| 10 A | Per-contact billing defaults (`contact_billing_defaults`), read by the new-invoice modal, job → invoice and complete-and-invoice; invoices write them back | 🟢 built |
| 10 B | `line_items.item` + detail, rendered by `lineItemParts` on the invoice PDF, TAC PDF, detail page, portal and quote PDF | 🟢 built |
| 10 C | Hours field follows a per-line By the hour / Per job toggle | 🟢 built (rule revised 2026-12-21) |
| 10 D | Draft invoices deletable from the list and the detail page | 🟢 built |
| 10 E | Stacked mobile line editor, one shared `InvoiceLinesEditor` | 🟢 built |

Owed on top of this:
- 🟢 **Migration run against production 2026-12-21**, no errors. Verified from the live
  database: 20 billing-default rows (one per contact with a turnover rate), 1 flagged as a
  TAC client (Anthony Wake), 0 untitled lines across 148 invoice and 61 quote lines, 0
  malformed line items, and RLS blocking anonymous reads. The billing panel renders for a
  manager in the app, which is the proof the SELECT policy exists.
- 🟢 **Checked in the running app** (local dev, 2026-12-21): billing panel, new-invoice
  prefill with the bill-to tick carried over, and the stacked line editor at 375px.
- 🟢 §10 C reworked after reading the live data: `tac_items` was empty, and all four TAC
  invoices use one code (DS0018) for both hourly and per-job work, so the code-driven rule
  could never have been right. Hours is now a per-line toggle defaulting to hourly, and
  DS0018 has been added to the catalogue (hourly, $47.38, GST-free).
- 🟢 Fixed during the app check: lines loaded from saved defaults carried no `subtotal`, so
  the editor showed $0.00 and the invoice total summed to zero until a field was touched.
  Subtotals are now derived (`withSubtotals`), never trusted from storage.
- 🟢 **Write-back deployed 2026-12-21** (commit `1e64394`, Ready in 1m 24s): an invoice now
  teaches that client's defaults, behind an on-by-default tickbox. `is_tac_default` is never
  written back.
- 🟢 **Deployed 2026-12-21** (commit `711b015`). The first build failed on an unrelated
  Turbopack/`next/font/google` cache fault; a redeploy without the build cache succeeded.
  Confirmed live: `/api/contacts/<id>/billing-defaults` answers 401 rather than 404.
- 🔴 **`crm.saltaircleaning.com.au` does not resolve** (NXDOMAIN) and shows Invalid
  Configuration in Vercel — the CNAME was never added at Hostinger. The app is reachable
  only at `fieldcrm-sigma.vercel.app` until it is. Unrelated to this work, found while
  verifying the deploy.
- 🟡 Deleting a draft writes no audit entry — see P3-14, which owes the `audit_log` table.
- 🟡 The quote calculator still joins title and scope with a line break into `description`
  rather than writing the two fields; it renders identically, but new quote data stays in
  the older shape until the quote builder's URL payload is changed with it.
