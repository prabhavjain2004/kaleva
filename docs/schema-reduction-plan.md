# Plan: fewer database tables

**Status:** proposal for review, not implemented. Revised 2026-11-05. This version replaces an earlier draft that aimed for 7 platform tables and about 65 to 75 tables overall. Both targets were dropped after review (see [Why this replaces the first draft](#why-this-replaces-the-first-draft)).

**Goal:** a cleaner, safer model, not the smallest possible table count. The table count is a result of good design here, never the target.

The live `kaleva` schema has **105 tables, 1,208 columns and 211 foreign keys** ([schema.md](./schema.md)). The earlier reduction (issue #88, decisions A168 to A176 in [braindump.md](./braindump.md)) took 129 tables to 99. Six tables added since then (see the end of this file) bring it to 105.

## Summary

| | Tables now | Tables after | Confidence |
|---|---:|---:|---|
| Platform control plane (subscriptions, billing, Super Admin) | 20 | **16** now (15 if `usage_records` is also removed) | High. Read against the code. Four merges done (see Status below). |
| Everything else | 85 | about 70 to 77 | Low to medium. Each area needs its own audit first. |
| **Whole schema** | **105** | **about 85 to 92** (75 to 80 at best) | Estimate. Do not quote it as a target. |

Going much below that means removing features or weakening financial, access-control or inventory integrity.

## Status (2026-11-05)

Tracked in issue #103. The first four platform merges are written and committed on `dev`. The owner applies the migrations.

| Step | State |
|---|---|
| Decision recorded (A203 to A206 in braindump.md) | Done |
| `plan_prices` into `plans.prices` | Written. Migration 0041 copies, 0042 drops. |
| `feature_flag_overrides` into `entitlement_overrides` (kind `flag`) | Written. Same migrations. |
| `promo_redemptions` into `subscription_payments` | Written. Same migrations. |
| `feature_flags` into code defaults and `platform_settings` | Written. Same migrations. |
| `usage_records` | Not done. The parity check passes; the owner decides (A206). |
| Migrations applied on the main schema | Not yet. The owner runs them. |

Checked: typecheck, lint, unit tests (629), `pnpm db:verify` and `pnpm db:doc-check` (all 42 migrations applied on a throwaway schema; the drop migration's row checks passed on the seeded data). Integration files `billing-entitlements` (23 of 24; see below), `phase8-platform-subscriptions`, `platform-console` and `razorpay-billing` pass. `billing-entitlements` needs `BILLING_PROVIDER=generic` and blank Razorpay keys on this machine, because `.env` selects the real provider. The one failure there ("refuses a paid checkout while no payment provider is live") asks for a 365-day price that no migration ever seeds (the lengths are 30, 90, 180, 360), so it fails the same way without this change; it comes from commit fbeb02f. The isolation suite was not run; run it once the migrations are applied.

## The test for every merge

Merge two tables only if the answer to all four questions is yes:

1. **Same lifecycle.** Are the rows created, changed and ended together? (One row per parent, or a list that is always read and written as a whole.)
2. **Same access rule.** Can one row-level-security policy and one set of grants describe every row? (Who reads, who writes, whether append-only.)
3. **Same constraints.** Can one set of unique keys and checks describe every row, without "if the type is X" exceptions?
4. **Same write pattern.** Do the rows avoid competing for the same row under concurrent writes?

If any answer is no, keep the tables apart. A separate table costs a policy, a registry entry and a test. A merged table with a wrong answer costs a security hole or a damaged ledger.

## Principles

- This is a consolidation, **not a feature-removal plan**. Subscriptions, billing, autopay, Super Admin access, feature controls and the tenant lifecycle all stay.
- Do not merge the core restaurant transaction tables to lower a count. Orders, bills, line items, payments, refunds, ticket items, audit records and the outbox stay relational.
- JSONB is for bounded configuration owned by one parent row, such as a product's price list. It is not for an unbounded financial ledger, and not for lists that need foreign keys.
- Append-only tables stay separate from mutable ones. The "app role cannot update or delete" rule is enforced per table.
- The current schema is the source of truth until a backfill, a comparison and a cutover have all passed.
- Migrations are forward-only. Never edit an applied migration. Export data before any destructive change.
- Money is integer paise. The server decides prices, availability, permissions and totals.

## Platform control plane: 20 tables to 15

The `Platform admin and subscriptions` section of [schema.md](./schema.md) lists 22 tables. `dashboards` and `staff_pins` sit there but are not part of the control plane, and are not touched here.

| Target table | Absorbs | Decision and reason |
|---|---|---|
| `platform_admins` | none | **Keep.** The Super Admin identity: password hash, encrypted MFA secret, status. |
| `platform_sessions` | none | **Keep.** One admin has several devices, and each session needs its own token hash, expiry, MFA completion, IP, device and revocation. A JSON session array on the admin row would make token lookup, single-device logout and expiry worse. |
| `support_access_grants` | none | **Keep.** A live, time-limited, audited permission for one restaurant, not an account preference. |
| `plans` | `plan_prices` | **Merge.** Prices are a bounded list owned by one product and edited together. Payments snapshot their own lines, so an old price is never lost. Validate with Zod and a database check. |
| `promo_codes` | none | **Keep.** Cross-restaurant redemption limits and its own admin screen. A code is not a price option. |
| `subscriptions` | none | **Keep.** Restaurant-level state and lifecycle (trial, active, grace, suspended). |
| `branch_entitlements` | none | **Keep as rows.** Read and updated per outlet and product inside transactions (trials, paid-through, add-on cancel). A JSON list on a restaurant row would lock the whole row for each renewal and lose the foreign keys to outlet and product. |
| `entitlement_overrides` | `feature_flag_overrides` | **Merge** with a `kind` column. Same shape (per restaurant, a key, on/off, sometimes a number), both tenant-scoped and written by the platform. Replaces part of A176. |
| `platform_settings` | `feature_flags` | **Merge, optional and small.** The list of flags and their built-in defaults is in code (it already was; the table only copied it). A default the platform changes is a setting named `flag.<key>` with the value `on` or `off`. This also removes the app role seeding a global table when a flag is read. The setting value stays text. |
| `subscription_payments` | `promo_redemptions` | **Merge.** The payment already holds `promo_code_id`, `promo_code` and `discount_paise`, and a redemption is one-to-one with an applied payment. See the counting rule below. |
| `subscription_invoices` | none | **Keep.** A numbered tax document that must not change. The payment beside it does change (`status`, `refunded_paise`, `applied_at`). |
| `subscription_refunds` | none | **Keep.** Append-only. A table that also holds mutable payments cannot carry that rule. |
| `subscription_autopay` | none | **Keep.** Its own provider lifecycle (created, authenticated, active, pending, halted). |
| `webhook_events` | none | **Keep.** A durable inbox of raw provider events with processing status and error. It is written by the webhook route, unlike configuration. |
| `tenant_deletions` | none | **Keep.** Its index on `organization_id` is not unique, so a restaurant can cancel a deletion and ask again. One row per restaurant would lose that history. It is also on the deletion module's retain list. |
| `usage_records` | removed, not merged | **Kept for now.** The parity check passes on dev data, but removing it has a cost: see below. Owner decision. |

Result: `plan_prices`, `feature_flag_overrides`, `promo_redemptions` and `feature_flags` go, so 20 becomes 16. If `usage_records` also goes, 15.

### Conditions

**Promo redemption counting.** (Corrected after reading the code; the first version of this plan asked for a lock at confirmation.) The limits `max_redemptions` and `per_org_limit` are checked when a checkout is quoted, and the payment is confirmed later by the provider's webhook, when the money has already been taken. Confirmation therefore cannot refuse a code, and no lock at that point can enforce a limit. The merge keeps the rule exactly as it is: a redemption is a payment that used the code and has been applied. `applied_at` is set once, under the lock on the payment's own row, so a repeated webhook cannot count a code twice. The merge does not make the existing gap worse, and does not close it: two checkouts started at the same moment on the last allowed use can both pass the quote. Closing it means reserving a redemption when a checkout starts, which changes what an abandoned checkout costs, so it needs the owner's decision (see Decisions for the owner).

**`usage_records`: parity holds, removal not done.** The code counts only `monthly_orders`, written by an outbox consumer on `order.created` ([usage.ts](../src/modules/subscriptions/usage.ts)), and it is read by the platform insights screens. It is used for reporting and never limits anything. Practice orders are told apart by `orders.is_test`. The read-only check `pnpm db:usage-parity` ([scripts/usage-parity-check.ts](../scripts/usage-parity-check.ts)) compares the stored counts with the counts derived from `orders` for every restaurant and month. On the dev data they agree. Two things stop me removing it without the owner:

1. **A new index on the busiest table.** `orders` has no index on `(organization_id, placed_at)`. The platform overview counts a whole month of orders across every restaurant, which without one is a scan of the orders table. The index fixes it, but it adds a write to every order. The stored counter costs one tiny upsert per order, outside the order's own transaction, and nothing on the read side. This fails the "same write pattern" question in the opposite direction: dropping a small table to burden a large one.
2. **Two of its three metrics are never written.** The code only ever writes `monthly_orders`. The `outlets` and `staff` metrics that the restaurant page in the console reads are always 0. Removing the table means either dropping them from that page or counting them live; both are small, but they change what the Super Admin sees.

So the recommendation is to keep `usage_records` unless the owner accepts the index. If they do: add the index, derive the monthly figure in `insights.ts`, count outlets and staff live, remove `registerUsageConsumer` and `usage.ts`, update the deletion lists, and drop the table in a later migration after re-running `pnpm db:usage-parity`.

### Considered and rejected

These were in the first draft. They fail the test above.

| Rejected design | Why |
|---|---|
| `organization_billing` (subscription, outlet entitlements, overrides, usage, deletion state and autopay in one row) | Six lifecycles in one row. Concurrent renewals, webhooks and trial changes contend for it. Foreign keys to outlet and product are lost. The deletion and entitlement history is lost. One policy cannot express tenant-visible and platform-only fields. The highest-risk merge in the first draft. |
| `subscription_transactions` (payments, invoices, refunds and redemptions as one typed ledger) | Different unique keys per type (`provider_payment_id` per provider, `idempotency_key` per restaurant, `provider_refund_id` per payment). Different mutability: payments change, invoices and refunds must not. The "immutable ledger" label is not true for payments. Different retention. |
| `platform_events` (webhooks, flags and settings in one table) | The webhook route must write rows while settings are read-only for the app. One table needs a type-based policy, and the `(provider, event_id)` key would have to be partial. |

### How this relates to decision A176

A176 kept several tables on purpose. This plan changes only some of them.

| A176 table | This plan |
|---|---|
| `plan_prices`, `entitlement_overrides`, `usage_records` | **Replaced.** Merged or removed as above. |
| `webhook_events`, `tenant_deletions`, `subscription_invoices`, `subscription_refunds` | **Stands.** Kept. |
| `staff_pins`, `qr_credentials`, `session_organizations`, `customer_verifications`, the order and ticket status histories | **Stands**, unless the audit of its area finds a different answer. |
| `areas`, `media_assets`, `private_files` | **Open.** Decide in the venue and files audit. |

The first step of the work is a new A-number in braindump.md that says this (see [Decision to record](#decision-to-record)).

## The rest of the schema

Only the platform area was read against the code. The rows below come from the first draft and from schema.md, and are **unverified opinions**. Each area needs the same four-question test, with its code and tests read, before any migration is written. Table counts are from [schema.md](./schema.md).

| Area (schema.md section) | Tables | Candidate merges | Verdict and main risk |
|---|---:|---|---|
| Platform plumbing | 5 | none | **Keep.** `idempotency_records`, `counters`, `outbox_events`, `audit_logs` solve different delivery, retry, numbering and audit problems. |
| Billing and payments | 6 | none | **Keep.** Bills, lines, adjustments, payments, refunds and online payment attempts are financial snapshots and append-only corrections. A gateway attempt is not proof of payment. |
| Reports and exports, Email | 4 | none | **Keep.** Daily close is an accounting snapshot; export jobs, email jobs and unsubscribes are separate job and state models. |
| Customer ordering and kitchen | 11 | order and ticket status histories into one typed table | **Leave.** A176 kept them. A generic history loses foreign keys and slows reports. |
| Staff identity (sign-in) | 8 | staff and customer identity into one set with a `realm` | **Defer, high risk.** Better Auth expects its own table shapes, and staff and customer cookies must stay separate. Only with a tested custom adapter and cross-realm security tests. |
| Restaurants, outlets and team; Roles and access | 9 | `branch_settings` onto `branches`; a waiter column on `tables` instead of `table_waiter_assignments` | **Audit, then maybe.** Keep memberships, permission sets, staff assignments and invitations as records. The waiter table was added in migration 0034, so check why it is a table before folding it. |
| Tables, QR, stations, tax, public page, files | 11 | `public_page_settings` into the restaurant; `media_assets` and `private_files` into `files` with a visibility field; `areas` into a label on tables | **Audit, then maybe.** Keep `handles` and `tax_rates` (dated history). Public and private file rules must stay enforced by policy, not by a filter in code. Keep `areas` if floor management is a real workflow. |
| Reservations and waitlist (inside the section above) | 2 | one typed `guest_bookings` table | **Defer.** Added in migration 0039 with different required fields and indexes. Little gain. |
| Menu | 10 | bounded schedules, featured lists and simple outlet override maps as JSONB | **Audit, then maybe.** Do not merge items with variants, or groups with modifiers. ID arrays lose referential integrity. First list every menu and report query. |
| Customers and loyalty | 9 | `customers`, typed append-only `customer_events`, `offers` | **Separate deep audit.** Biggest possible saving, and a mutable bill or points history must never replace the ledger. Needs the owner's answers on loyalty and coupons (A171). |
| Stock, purchasing and expenses | 10 | typed `purchase_documents` and lines; expense category as a controlled value | **Audit, then maybe.** Keep inventory items, locations and append-only stock movements. Keep recipe components relational if ingredient-level reporting is needed. |

## Order of work

1. **Prerequisites.** Confirm which migrations are applied on the main schema (0030 to 0033 were "not yet run" when the first plan was written). Do not stack new migrations on unapplied ones. Reconcile the table count so schema.md, the migrations and this plan agree.
2. **Record the decision** in braindump.md (see below).
3. **Platform merges, one commit and one migration each**, easiest first:
   1. `plan_prices` into `plans`
   2. `feature_flag_overrides` into `entitlement_overrides`
   3. `promo_redemptions` into `subscription_payments` (counted from applied payments; the rule is unchanged)
   4. `feature_flags` into `platform_settings` (optional)
   5. `usage_records` removed (only after the parity check and the owner accepting the index below; not done)
4. **Audit the other areas** in this order, each ending in a short written decision: Restaurants and Roles; Tables, public page and files; Stock and purchasing; Menu; Customers and loyalty.
5. **Only if wanted, last:** the identity merge and the reservations merge, after an explicit security and reporting review.

## How each merge is done

1. Read the code and tests for the table. Write what was checked in the commit message.
2. Define the new shape: Zod schema, JSON size limits, constraints, indexes and the queries it must support.
3. Add the new shape in a forward migration. Copy existing rows with `INSERT ... SELECT`. Copy provider ids and idempotency keys exactly.
4. Compare old and new: row counts and key totals. For anything touching money flow (payments, refunds, invoice totals, webhook idempotency), also compare results through the service layer before accepting new-model-only writes. Small configuration merges do not need a long dual-read window.
5. Switch reads and writes. Keep the old table until the comparison is clean.
6. In the same change, update: the Drizzle schema, RLS policies, the tenant-isolation registry with a cross-tenant negative test, the deletion module's retain and remove lists, tests and `schema.md`. Run `pnpm db:doc-check`.
7. Export, then drop the old table in a later migration.
8. Run `pnpm lint`, `pnpm typecheck` and `pnpm test:unit` per merge. Run `pnpm test:integration` and `pnpm test:isolation` once at the end of a group (they run on Neon and are slow).

## What could go wrong

| Risk | How it shows up | Control |
|---|---|---|
| A merged table gets a wider policy than the tables it replaced | A setting becomes writable from a webhook path, or a tenant can read a platform-only row | Write the policy first. Add a cross-tenant negative test and a test that the app role cannot write platform-only rows. |
| Append-only is lost | A refund or invoice can be edited after the fact. The GST and audit trail weaken | Keep refunds and invoices as their own tables with the existing no-update, no-delete rule. |
| A price stored as JSON is wrong | Checkout charges the wrong amount | Validate with Zod on save and a database check. The server stays the only source of price. Payments keep their own snapshot. |
| A promo code is used more times than allowed | Two checkouts started together on the last allowed use both pass the quote. This gap exists today and the merge keeps it as it is | Count only applied payments, once (`applied_at`). Open decision: reserve a redemption when the checkout starts. |
| The derived order count differs from the old stored one | The Super Admin overview shows other numbers, or practice orders are counted | Per-restaurant, per-month comparison before dropping. Keep the table if the difference matters. |
| Deletion or entitlement history is lost | A restaurant cancels and re-requests deletion and the first request is gone | Keep `tenant_deletions` and `branch_entitlements` as rows. |
| A merge breaks account deletion | The deletion module classifies every table that carries an organisation and its test fails, or a new table is missed and data is wrongly kept or removed | Update the retain and remove lists in the same change. Keep the existing test. |
| Migrations stack on unapplied ones | A failed run is harder to untangle | Confirm what is applied on the main schema first. One merge per migration. |
| An earlier decision is silently overturned | A176 and this plan disagree and a later session reverts one | Record the new decision in braindump.md, naming the A176 items it replaces. |
| JSON or arrays cannot be checked by the database | A deleted outlet or product leaves a stale id | Use JSONB only for bounded config. Validate in the service in the same transaction. Keep relational rows where integrity matters. |
| The docs go stale | schema.md, the registry or counts no longer match | Update them in the same commit as each merge. `pnpm db:doc-check` must pass. |
| The work never ends | Merges keep being added to hit a number | Stop at the list above. Any further merge must pass the four-question test and have its own audit. |

## Decisions for the owner

1. **Goal.** Fewer tables, or a cleaner design? This plan assumes the second, which stops the platform area at 15.
2. **`usage_records`.** Keep it (recommended), or remove it and accept a new index on `orders` (see above)? If limits on orders, staff or outlets may come back, keep it.
3. **Main schema.** Are migrations 0030 to 0033 applied there yet?
4. **Loyalty, coupons and Purchases** (A171). These decide how far the Customers and Stock audits can go.
5. **Promo code limits under simultaneous checkouts.** Today two checkouts started together on the last allowed use can both pass. Reserve a redemption when a checkout starts (closes the gap, but an abandoned checkout then holds a redemption until it expires), or accept the gap (a limit can be passed by the number of checkouts in flight at the same moment)?

## Decision to record

Proposed text for the next free A-number in braindump.md:

> **Platform tables: merge only where lifecycle, access rule, constraints and write pattern match.** `plan_prices` becomes a validated list on `plans`. `feature_flag_overrides` joins `entitlement_overrides` (with a kind). `promo_redemptions` is folded into `subscription_payments` (a redemption is an applied payment that used the code). `feature_flags` may join `platform_settings`. `usage_records` is removed once derived monthly order counts match the stored ones. Replaces those parts of A176. Kept as they are: `branch_entitlements`, `subscription_invoices`, `subscription_refunds`, `subscription_autopay`, `webhook_events`, `tenant_deletions`, the Super Admin tables. Platform goes from 20 to 15 tables. | Merging billing, ledger and configuration tables into one wide row or one typed table mixes lifecycles and weakens append-only and policy rules. To reverse: restore from the export and the migration before the merge.

## Why this replaces the first draft

The first draft aimed for 7 platform tables and about 65 to 75 overall. After review against the code:

- Three of its seven tables (`organization_billing`, `subscription_transactions`, `platform_events`) each mixed rows with different lifecycles, access rules or constraints.
- Cutting the platform area to 7 would have saved 13 tables. At 15 it saves 5. The overall 65 to 75 estimate depended on that saving, and on merges (identity, status histories, reservations) that are deferred or were already declined.
- The first draft said `subscription_invoices` could merge into payments, and that `usage_records` could be deleted outright. A closer look showed that invoices are immutable tax documents, and that `usage_records` is live reporting data that needs a parity check first.
- The audit table in the first draft did not add up to the 105 tables in schema.md. The table above uses the section counts from schema.md.

## Earlier reduction (issue #88), for reference

| Wave | Migration | Tables | What changed |
|---|---|---|---|
| 1 | 0030 | 129 to 120 | Printing, integrations, Split Bill and UPI AutoPay removed (9 tables). |
| 2 | 0031, 0032 | 120 to 102 | 19 tables merged into the tables they describe, plus one new `counters` table. |
| 3 | 0033 | 102 to 99 | Staff outlet and counter lists became columns; counted cash is read from the audit log. |

Decisions A168 to A176. Not cut because the owner had not decided: loyalty and coupons, promo codes, Purchases (A171). Six tables added by migrations 0034 to 0040 brought the count to 105: `table_waiter_assignments`, `customer_account_links`, `ticket_flags`, `reservations`, `waitlist_entries` and `subscription_autopay`.
