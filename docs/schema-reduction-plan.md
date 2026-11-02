# Plan: fewer database tables

Written 2026-11-02. Status: **done on `dev`, migrations not yet run on the main schema** (issue #88). 129 tables became 99. The decisions taken are A168 to A176 in [braindump.md](./braindump.md).

## Outcome

| Wave | Migration | Tables | What changed |
|---|---|---|---|
| 1 | 0030 | 129 to 120 | Printing, integrations, Split Bill and UPI AutoPay removed (9 tables). |
| 2 | 0031, 0032 | 120 to 102 | 19 tables merged into the tables they describe, plus one new `counters` table. |
| 3 | 0033 | 102 to 99 | Staff outlet and counter lists became columns; counted cash is read from the audit log. |

Kept on purpose and why: A176. Not cut because the owner has not decided: loyalty and coupons, promo codes, Purchases (A171). Cutting those would take the count to about 88 to 90. Going well below that means removing features, not tidying tables.

The sections below are the original proposal, kept for the reasoning.

## Why

The database has 129 tables ([schema.md](./schema.md)). Every table costs: row-level-security policies, a tenant-isolation registry entry and test, migrations, service code and documentation. Many of the 129 are tiny one-row settings tables, copies of the same idea (two translation tables, four number-counter tables, five separate history logs) or belong to features that are switched off or not started. The aim is a smaller, cleaner model that stores the same data in a well-structured way, without losing anything the product needs.

## What was measured

Row counts come from the **development** Neon database (3 restaurants, 6 users, 15 orders). A table with 0 rows may be a feature nobody has tried yet, so row counts alone never justify a deletion. Code usage is the number of non-test source files that reference the table.

| Finding | Tables |
|---|---|
| Hold no rows at all in dev | 69 of 129 |
| Referenced from exactly one code file (usually only their own module) | 50 |
| Belong to screens already switched off by the owner on 2026-10-25 (braindump A97, `src/lib/hidden-features.ts`) | `printers`, `print_jobs`, `api_keys`, `webhook_endpoints`, `webhook_deliveries` |
| Belong to Split Bill, which was removed | `bill_splits` |
| Belong to UPI AutoPay (zero rows, not shipped) | `mandates`, `mandate_events`, `billing_accounts` |

Not a problem, and kept as is: the core money and order tables (`orders`, `order_lines`, `bills`, `bill_lines`, `payments`, `refunds`, `stock_movements`, `audit_logs`). They are append-only or financial history and should stay as proper relational tables.

Two earlier statements are corrected here. The 28-table "platform admin and subscriptions" section is a mixed bag (it includes `dashboards` and `staff_pins`), and only 10 of those 28 came from the recent billing migration (0028). Also, an early estimate of about 68 tables was optimistic. The real target below is **about 75 to 80 without removing any feature, and about 60 to 70 if the optional product cuts are made.** Reaching 20 to 30 is not possible for this feature set.

## Wave 0: decisions for the owner (no code)

Each line says what the table count does for either answer. "Recommend" is my suggestion, not a decision.

| # | Question | If cut | Recommend |
|---|---|---|---|
| D1 | Printing and integrations (printers, print jobs, API keys, webhooks) were hidden on purpose. Delete the tables and code, or keep them hidden? | -5 | Delete. They come back from git history if wanted. |
| D2 | UPI AutoPay: not shipped, zero rows. Drop it until it is built? | -3 | Drop. |
| D3 | Loyalty points and coupons (`loyalty_rules`, `loyalty_ledgers`, `coupons`, `coupon_redemptions`). Needed for the first version? | -4 | Ask the owner. The Guests module was only just brought back. |
| D4 | Promo codes for subscriptions (`promo_codes`, `promo_redemptions`). Needed at launch? | -2 | Ask the owner. |
| D5 | Purchasing (suppliers, purchase orders) as a paid module. Keep? | -3 to -5 | Ask the owner. Stock and Expenses are separate from this. |

## Wave 1: remove what is dead or already off (-9 to -17)

Delete the tables, their services, tests, registry entries and the matching `schema.md` sections.

- `bill_splits` (Split Bill is gone).
- D1: `printers`, `print_jobs`, `api_keys`, `webhook_endpoints`, `webhook_deliveries`, plus the print and integration code and the entries in `hidden-features.ts`.
- D2: `mandates`, `mandate_events`, `billing_accounts`.
- D3, D4, D5 as decided.

Result without the optional cuts: 129 to 120.

## Wave 2: safe merges (-26)

Each merge copies existing rows into the new home before the old table is dropped. In every case read the code first and confirm nothing queries the old table in a way the new shape cannot answer.

| Merge | Into | Removes |
|---|---|---|
| Per-outlet settings: `branch_menu_settings`, `service_charge_settings` | columns on `branch_settings` | 2 |
| Weekly and special hours: `branch_hours`, `branch_special_hours` | one validated `jsonb` column on `branch_settings` | 2 |
| `session_organizations` | a column on `sessions` | 1 |
| `onboarding_progress` | a `jsonb` column on `organizations` | 1 |
| `onboarding_events` | dropped (funnel stats can use `audit_logs`) | 1 |
| Four number counters: `branch_counters`, `invoice_sequences`, `purchase_order_counters`, `service_invoice_sequences` | one `counters` table (scope, key, value) with the same atomic increment | 3 |
| `menu_item_translations`, `menu_category_translations` | a `translations` `jsonb` column on the item and category | 2 |
| `menu_change_log`, `order_revisions`, `entitlement_events` | `audit_logs` (already has actor, action, entity, before, after) | 3 |
| `permission_set_items` | a `text[]` of permission keys on `permission_sets` | 1 |
| `staff_pins` | three columns on `organization_memberships` | 1 |
| `webhook_events` | `idempotency_records` (new scope) | 1 |
| `tenant_deletions` | columns on `organizations` (it already has a `pending_deletion` status) | 1 |
| `usage_records` | counted live when a limit is checked | 1 |
| `subscription_invoices` | invoice number and date columns on `subscription_payments` | 1 |
| `subscription_payment_lines` | a `jsonb` column on `subscription_payments` | 1 |
| `entitlement_overrides` and `feature_flag_overrides` | one overrides table | 1 |
| `billing_notices` | the outbox's existing `dedupe_key` | 1 |
| `reconciliation_records` | `daily_closes` (it already holds expected cash, counted cash and variance) | 1 |
| `back_office_settings` | columns on `branch_settings` or `organizations` | 1 |

Result: 120 to 94.

## Wave 3: deeper merges (-13), do only if Wave 2 went cleanly

These lose a foreign key or change how something is looked up, so each needs a short decision note.

- `staff_assignment_branches`, `staff_assignment_stations` into `uuid[]` on `staff_assignments` (-2). The database can no longer guarantee the IDs exist, so deleting a station must clean the arrays.
- `qr_credentials` into columns on `tables` (-1). An old QR still fails closed because its hash no longer matches.
- `areas` into a text label on `tables` (-1).
- `media_assets` and `private_files` into one `files` table with a visibility flag (-1).
- `order_status_history` and `ticket_status_history` into one `status_history` (-1).
- `branch_modifier_overrides` into `branch_item_overrides`, and `featured_items` into a column (-2).
- `subscription_refunds` into `subscription_payments` as a refund row (-1), and `plan_prices` into a `jsonb` column on `plans` (-1).
- `stock_locations` and `supplier_invoices` into their parents (-2).
- `customer_verifications` into `verifications` with a realm column (-1).

Result: 94 to 81. With D3 and D4 cut: about 75.

## How each step is done

1. Read the module's code and tests for that table. Write down in the commit message what was checked.
2. Write a forward migration `0030_...` onward: create the new shape, copy rows with `INSERT ... SELECT`, drop the old table. Never edit an applied migration, because `db:verify` checks their hashes.
3. Change the schema file, services, row-level-security policies, tenant-isolation registry and cross-tenant negative tests together.
4. Update the matching section of [schema.md](./schema.md).
5. Run `pnpm lint`, `pnpm typecheck` and `pnpm test:unit` after each step. Run `pnpm test:integration` and `pnpm test:isolation` once at the end of each wave (they run on Neon and are slow).
6. One commit per merge, pushed to `dev` after the wave's integration run is green.

## Keep the doc honest afterwards

`schema.md` had already drifted (stale counts, one missing table, three missing columns, one wrong flag). Add a small script, `pnpm db:doc-check`, that lists the live tables and columns and fails if `schema.md` is missing any. Build it first, so every wave can prove the doc is current.

## Risks

- **Data loss:** low, because every step copies rows before dropping, and the dev database is the only database today.
- **Lost foreign keys:** array and `jsonb` columns cannot be checked by the database. Limited to Wave 3 and noted per item.
- **Row-level security:** a new or widened table must have its tenant policies, or isolation breaks. The existing isolation suite catches this.
- **Paid modules:** Stock, Purchases, Expenses and Guests were brought back on purpose in the latest commit. They are only cut through D3 and D5.
