# FieldCRM — Engineering Spec (the standard, effective 2026-07-31)

This is the governing standard for all future work on FieldCRM. Where existing code
conflicts, the conflict is recorded in `AUDIT-vs-SPEC.md` and closed deliberately —
not silently.

## 0. Mission
Commercial-grade, multi-tenant field service management + CRM for the Australian
trade services market. Benchmark: Jobber, ServiceM8, Tradify, GoHighLevel. Must beat
all of them on automation depth and Australian tax compliance, and lose to none of
them on reliability.

## 1. Quality bar — every change must satisfy all of these
1. Typed end to end. No `any`, no unchecked casts, no `@ts-ignore`.
2. Every DB mutation goes through a server action or route handler with **Zod-validated**
   input. Never trust the client.
3. Every table has RLS enforced by tenant. RLS is the security boundary, not app code.
4. Money = integer cents. Timestamps = `timestamptz` stored UTC, rendered Australia/Melbourne.
5. Every list endpoint paginated and indexed. No unbounded `select *`.
6. Every external call (Stripe, Twilio, Resend, Google, Anthropic) wrapped in a
   retry-with-backoff client, idempotent, logged to an outbound event table.
7. Every user-facing error is actionable. No raw exception text in the UI.
8. Every feature ships with tests: unit for business logic, integration for the data
   layer **with RLS assertions**, and at least one Playwright path for the critical flow.

Ambiguity rule: state it, choose what a paying tradie would prefer, record the
assumption in `DECISIONS.md`.

## 2. Stack (fixed)
Next.js 14+ App Router (RSC default) · TypeScript strict · Supabase (Postgres, RLS,
Edge Functions, Realtime, pg_cron, pgvector) · Supabase Auth (email + magic link +
Google) · Stripe (Checkout, Payment Links, Connect) · Twilio (AU sender IDs, +61) ·
Resend (per-tenant verified domains) · Google Maps Platform (Places, Distance Matrix,
Directions) · Anthropic Claude (server-side only) · Tailwind + shadcn/ui ·
Supabase Storage (signed URLs only) · Edge Functions + pg_cron + durable job queue ·
Vercel.

## 3. Australian requirements — non-negotiable (the moat)
- **AUD only** in v1. Cents integers. Display `$1,234.56`.
- **GST 10%.** Every line item carries `tax_treatment`: `gst | gst_free | input_taxed`.
  Totals reconcile to the cent; rounding applied on the tax line, not per item, and the
  rule is documented.
- **ABN** validated with the modulus-89 checksum (not a regex). Stored formatted
  `12 345 678 901`. Tenants without an ABN are flagged for no-ABN withholding warnings.
- **Tax invoice compliance.** Over $82.50 inc GST must show: "Tax Invoice", supplier
  identity, supplier ABN, issue date, item description, GST amount (or a statement that
  the total includes GST), and the buyer's identity/ABN where total ≥ $1,000. A validator
  blocks sending a non-compliant invoice.
- **Timezone** Australia/Melbourne with DST. Store UTC. No date maths on local strings.
- **Phone** normalised to E.164 `+61…` on write. Accept `04xx`, `+614xx`, `(03) 5xxx`.
- **Addresses** AU format, state enum, 4-digit postcode validation, Places restricted
  to `country: au`.
- **Public holidays** per-state table, VIC seeded minimum; scheduling and SLA timers respect it.
- **Export** CSV/journal shaped for Xero and MYOB, plus a BAS-ready GST summary by period.

## 4. Data model conventions
Multi-tenant shared schema, tenant key `not null` on every business table.
Every table: `id uuid default gen_random_uuid()`, tenant key, `created_at`, `updated_at`,
`created_by`, soft delete via `deleted_at`.
- RLS policy on every table (tenant match + role check for write).
- `tests/rls.spec.ts` proves tenant A cannot read/update/delete tenant B's rows on
  **every** table. This test gates merges.
- Index `(tenant_id, created_at desc)` and every FK.
- Status fields are Postgres enums, never free text.
- Totals computed in **one shared pricing module** used by server, PDF and email
  renderers, so quote / PDF / invoice can never disagree.

Domain groups: core (tenants, users, members, invites, audit_log) · CRM (contacts,
properties, leads, sources, pipelines, stages, deals, activities, notes, tags) · sales
(quotes, line items, versions, price book, templates, quote_events with IP+timestamp) ·
delivery (jobs, visits, assignments, checklists, photos, notes, timesheets, gps_pings,
materials) · money (invoices, payments, refunds, credit notes, recurring plans,
payment_intents, stripe_events) · automation (workflows, triggers, steps, runs,
templates, outbound/inbound messages, conversations) · ops (job_queue,
webhook_deliveries, feature_flags, usage_counters, subscription).

## 5. Modules (done = UI + server actions + tests + RLS coverage)
Auth/tenancy · contacts+properties · lead capture · pipeline · price book + quoting ·
scheduling/dispatch · offline-first field PWA · invoicing · insurer billing (TAC) ·
payments · automation
engine · two-way messaging · reviews · reporting · AI layer · settings · client portal ·
platform billing.

## 6. AI layer — server side only
Rate-limited per tenant, cost-metered into `usage_counters`, human-reviewable by default.
Lead responder (60s first reply, auto-send opt-in) · quote drafting from price book only
(never invents prices) · job summarisation · inbox triage · follow-up copywriter ·
"ask your business" NL reporting via parameterised, tenant-scoped, whitelisted queries
(never raw model SQL to the DB). Prompt templates live in version-controlled files, not
the DB. Log prompt, model, tokens, latency on every call.

## 7. Differentiators to build deliberately
Zero-touch lead→cash · offline-first field app · speed-to-lead measured and shown on the
dashboard · quote intelligence (alert on second open) · true job costing (labour +
materials → gross margin per job) · compliance that just works (BAS export, compliant
tax invoices) · sub-second UI (LCP < 2s on 4G mobile).

## 8. Working method
Per phase: state phase + acceptance criteria → list files before writing → write full
code (no placeholders/TODOs) → write tests → give exact migration + verify commands →
report done / deferred / assumptions. Stop for review before the next phase.

## 9. Third-party / insurer billing — TAC (Victoria)
Some work is delivered to a **client** but paid by an **insurer**. TAC — Victoria's
no-fault transport accident injury insurer — is the first such payer, funding **household
help / domestic assistance** for injured clients. The rule: this is a normal invoice with
a different bill-to, never a parallel invoice entity.

Two preconditions sit outside the software: the business must be a **registered TAC
provider** (that registration, not the invoice, is where TAC gets the bank details), and
the service must normally be **approved by TAC for that client** first — which is where a
purchase order number comes from.

**Party model.** `contact_id` remains the client, so job linkage, history and lifetime
value keep working unchanged. TAC is never stored as a contact; the payer identity is a
constant rendered by the template (TAC, GPO Box 2751, Melbourne VIC 3001). A single
`is_tac` flag on the invoice selects the behaviour. Default false — the standard invoice
editor and PDF are unchanged for every non-TAC invoice.

**Fields.**
- `organisations`: `provider_name`, `provider_type`, `provider_medicare_stem`. Set once
  in Settings. Business name, ABN, address and bank details already exist and are reused.
- `contacts`: `tac_claim_number`, `date_of_birth`, `tac_date_of_accident`. Entered once
  per client; client name and address already exist.
- `invoices`: `is_tac`, `tac_purchase_order`, and `tac_snapshot jsonb` holding the
  client's claim number / DOB / date of accident **copied at send time**. Editing a
  contact must never retrospectively alter a submitted invoice.
- `tac_items` (new): `code`, `description`, `rate`, `unit` (`hours | qty`),
  `tax_treatment` default `gst_free`. A tenant-owned library grown through use, not an
  import of the published fee schedule. Selecting an item fills description and rate.
- `line_items`: optional `tac_code`, `duration_hours`, `qty`, `service_date` (TAC's
  "date of service" is per line, since one invoice can span several dates). Additive —
  existing rows are untouched and no backfill is required. These keys must be declared
  in `zLineItem`, which strips anything undeclared.

**GST.** TAC lines default to `gst_free` per §3. The GST column still prints, showing
`$0.00`, because TAC requires the field to be present. Overridable per line.

**PDF.** A second template selected by `is_tac`, in TAC's own section order: TAC details ·
your business details · client details · provider details · service lines (item number,
date of service, description, duration or quantity, fee, GST, total) · purchase order
number · bank details. Delivered by email or post; the existing numbering, shared
document counter and tax-invoice validator apply unchanged.

**Required fields.** `validateTacInvoice` blocks a send that is missing anything TAC
needs. Two deliberate softenings: the claim number may be replaced by the date of
accident (TAC's own rule), and a missing **date of birth warns rather than blocks**
(decided 2026-12-06) — the claim number identifies the client, so a missing DOB is at
worst a query from TAC, not a rejection.

**Behaviour.** TAC invoices otherwise behave as any other invoice, with one exception:
they are **excluded from overdue/payment-reminder automation** (`where is_tac = false` in
`src/lib/overdue-reminders.ts`). The client is the injured person, not the payer, and must
never be chased for money the insurer owes.

**Payment receipts.** The same party problem as the reminders, in the other direction:
the TAC pays, so a receipt addressed to the client would be false on its face and would
disclose their claim number to someone who is not the payer. `src/lib/receipts.ts` holds
the single rule — `resolveReceiptTarget` — used by the record-payment route, the resend
route and the receipt PDF route:
- Ordinary invoice → the contact, at the same address the invoice went to (so a builder's
  `invoice_email` override applies to the receipt too).
- TAC invoice → `organisations.tac_invoice_email`, and **nowhere else**. A missing address,
  or one not ending `@tac.vic.gov.au`, **blocks** the receipt; it never falls back to the
  client. The payment is still recorded and the PDF still downloadable.

The TAC receipt PDF names the Transport Accident Commission under "Received from", with
the client, claim number and purchase order as claim reference rows; the client's address,
phone and DOB are not repeated on a receipt. The email uses TAC-specific prose
(`defaultTacReceiptSubject` / `defaultTacReceiptMessage`) — no greeting, no thanks for a
payment the recipient's client did not make — and the review-request CTA is suppressed,
since an insurer is not a customer to ask for a Google review.

**Extensibility.** `is_tac` is deliberately a boolean, not a payer enum. A second insurer
(WorkSafe, NDIS) is a schema change at that time, not speculative generality now.

---

## 10. Invoicing ergonomics — billing defaults, line structure, draft lifecycle

Seven changes requested 2026-12-21, all inside the invoice editor and its documents.
Nothing here alters the numbering contract (§ gapless numbering) or the TAC party model
(§9): a TAC invoice is still addressed to the insurer, the client is still `contact_id`,
and a sent invoice still prints from its frozen `tac_snapshot`.

**A. Billing defaults live on the contact, not on history.** Edited on the contact's
Invoices tab (`BillingDefaultsPanel`), which uses the invoice line editor itself rather than
a reduced copy, so what is saved looks exactly like what appears on the invoice. Re-keying a regular client's
clean type, price and TAC item number on every invoice is the complaint. The fix is a
saved default, not a guess from the last document — a one-off job must never silently
reappear priced as the standing arrangement.

- `contact_billing_defaults` (new): `contact_id`, `is_tac_default boolean`, `lines jsonb`
  (an ordered array of the same line shape the editor uses — item, detail, qty,
  unit_price, tax_rate, and for TAC `tac_code`), `updated_at`. One row per contact,
  nullable throughout; a contact with no row behaves exactly as today.
- Edited on the contact record, under Billing, beside the existing `invoice_email` /
  `cc_email` overrides — the same idea, so the same place.
- **New invoice** for a contact that has defaults: the bill-to switch is set from
  `is_tac_default` and the line grid is pre-filled from `lines`. Every field stays
  editable; the defaults are a starting point, never a lock.
- **Job → invoice conversion** reads the same row, which is what fixes (G): a TAC client's
  converted invoice arrives already flagged `is_tac`, so the send button reads
  "Send to TAC" and routes to `organisations.tac_invoice_email` instead of defaulting to
  the client. The bill-to switch remains visible and flippable on the draft, so a TAC
  client's private-pay job can still be billed to them directly.
- Saving defaults never touches an existing invoice. Defaults are read at creation only.
- **Invoices teach the defaults back** (added 2026-12-21). Creating or amending an invoice
  rewrites that client's `lines` from the invoice, so the next one starts from what was
  actually billed rather than from whatever was seeded once — the same bargain as
  `remember_rate` on a logged clean. A **Remember these lines for this client** tickbox,
  on by default, is cleared for a one-off. What is remembered is the shape of the work
  (wording, rate, hours, TAC item number); the service date is dropped as true of one
  invoice only, blank lines are dropped, and no subtotal is stored since it is derived
  wherever it is read.
- `is_tac_default` is **never** written back. Who pays is a standing fact about the client,
  set on their record: one privately-paid job must not silently redirect every future
  invoice away from the insurer, nor one TAC job redirect them to it. The single exception
  is a client with no row yet, where there is no standing answer to preserve and the
  invoice's own bill-to seeds it.

**B. Line items become item + detail.** `line_items[]` gains `item text` (short, the thing
sold) alongside the existing `description`, which is demoted to the optional detail line.
Documents print the item in **bold on its own line** with the detail beneath it in the muted
body size — invoice PDF, TAC PDF, the invoice detail page and the client portal. The split
itself is one function, `lineItemParts` in `src/lib/line-item.ts`, which every surface calls
instead of deciding for itself. The invoice email renders no line table (it carries the PDF),
so there is nothing to change there. The quote PDF has always printed a bold title with the
scope beneath, split on a line break; it now reads that from the same function, so quote and
invoice cannot drift apart.

The quote **calculator** still writes its title and scope joined by a line break into
`description`. That renders identically through `lineItemParts`, so it is left as it is;
moving it to the two fields means changing the shape passed through the URL to the quote
builder, which is its own change.

Migration: for every existing line, the first sentence or first line break of
`description` becomes `item` and the remainder becomes the detail; a one-line description
becomes the item with no detail. The editor stops title-casing or capitalising what is
typed — the value is stored and printed verbatim.

**C. The Hours field follows the LINE, not the item number.** Revised 2026-12-21 against
the real invoice history: every TAC line Salt Air has ever raised carries the same item
number, **DS0018** — hourly home services (3 hrs at $47.38) and per-job window cleaning
($300, fly screens at $7 × 7) alike. So the code cannot decide the measure. Marking DS0018
hourly leaves an Hours box on a window clean; marking it per-unit strips the Hours figure
TAC wants on home services.

Each TAC line therefore carries an optional `tac_unit` (`hours | qty`), set by a **By the
hour / Per job** toggle on the line. Precedence: the line's own `tac_unit`, else the
`tac_items.unit` for its code, else **hourly** — the common case, and the safer default,
since a stray Hours box is a nuisance where a missing one loses a figure. Switching a line
to Per job removes the Hours input (absent, not merely blank), clears `duration_hours`, and
carries the quantity into `qty` so the TAC PDF's measure column still prints. Picking a code
the catalogue knows sets the toggle's starting position, unless the line was already
switched by hand.

Picking a code fills **blanks only** — the item wording and the rate are left alone if the
line already has them. With one item number covering several jobs, typing DS0018 on a $300
window clean must not overwrite it with the catalogue's hourly $47.38. Clearing the field
first pulls the catalogue value in.

**D. Drafts are deletable.** An unsent draft can be deleted from the invoice list and from
the invoice detail page. Deletion is permitted only while `status = 'draft'` and
`sent_at IS NULL`, and it is a real delete, not a void. No number is released, because a
draft holds none: `assign_invoice_number()` returns early for `status = 'draft'` and
`finalize_invoice_number()` draws the number at send. Anything already numbered — a sent
invoice, or a deposit invoice inserted as `sent` — is **not** deletable and remains
void-only, which is what keeps the sequence gapless. A delete asks for confirmation naming
the client and amount. **No audit entry is written: this schema has no `audit_log` table**,
despite §4 listing one — building it is its own change, and the delete is manager-only and
confirmed. Deleting a draft converted from a job also unlinks the job and returns it to
`completed`, so the work is invoiceable again rather than stranded.

**E. The mobile editor is laid out, not wrapped.** On narrow screens each line is a stacked
card with full-width labelled fields rather than a squeezed desktop grid: item, detail,
then qty / price / total on one row of equal thirds, then the TAC row — item no., date of
service, and hours only when § C allows it — each full width. No input narrower than its
own content, and the row's total right-aligned under the fields it sums. Verified at
375 px.
