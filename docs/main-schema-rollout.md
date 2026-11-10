# Applying migrations to the main schema, and the real-server checks (Final F.1 to F.7)

Refs: issue #19, `progress.md` Final F.1 to F.7, braindump A207. Written for the owner, who runs these steps. Nothing here has been run against the main schema.

## Where things stand

Every migration, `0000` to the latest, is applied from scratch to a per-run test schema on every run, and the tests, the isolation suite and the Playwright journeys pass there. What is **not** done is the same on the main application schema (`kaleva`, the default in `src/lib/db/urls.ts`). The project rule for that schema is "additive only", and some migrations are not. Read-only checks below decide whether each one is safe. Each migration runs in its own transaction (`migrateSchema` in `src/lib/db/admin.ts`), so a failing migration rolls back whole and leaves the schema as it was.

Which migrations are already applied is recorded in `"kaleva"."__kaleva_migrations"`. Start with:

```sql
select tag, applied_at from kaleva.__kaleva_migrations order by tag;
```

If that table does not exist, nothing has been applied and every section below applies. If it lists a tag, that migration is done and its section can be skipped.

## What is not additive

### 0013 (`0013_magical_adam_destine.sql`)

| Statement | Effect on existing rows | Verdict |
|---|---|---|
| Replace `payments_method_chk`: adds `online` | The new list contains every old value. | Safe. |
| Replace `organizations_status_chk`: adds `deleted` | The new list contains every old value. | Safe. |
| Add `subscriptions_suspended_by_chk` | New rule on an existing column. Fails if a row has another value. | Check first (query 1). |

Between the drop and the add of a constraint the table is briefly unchecked, but this happens inside the migration's transaction.

### 0014 (`0014_glamorous_spot.sql`) changes tables created by `0012`

| Statement | Effect | Verdict |
|---|---|---|
| `expense_entries.expense_date` from `text` to `date` (`USING expense_date::date`) | Fails if any value is not a valid date. | Check first (query 2). |
| `min_stock_threshold`, `quantity_required`, `quantity_change` from `numeric(12,3)` to `numeric(14,3)` | Widening, nothing is rounded or lost. | Safe. |
| `ingredients.min_stock_threshold` and `cost_paise_per_unit` set to `NOT NULL` | Fails on a row that holds NULL. Both columns had a default, so a NULL needs an explicit insert. | Check first (query 3). |
| Unique indexes on `lower(name)` for `expense_categories` and `ingredients` (were case-sensitive) | Fails if two names in one restaurant differ only by case. | Check first (query 4). |
| New check constraints on `0012` tables (amounts above zero, non-zero movements, allowed reasons and units, no self-approval) | Each fails if a row breaks it. | Check first (query 5). |
| Foreign keys replaced by composite `(id, organization_id)` keys, and `customer_consents` and `loyalty_ledgers` pointing at `org_customers` | Fail if a row points across restaurants. Not possible through the app, which scopes every write. | Check first (query 6). |
| `customer_consents` default for `granted` dropped and for `source` changed | Defaults only. Existing rows are unchanged. | Safe. |

If every `0012` table is empty, none of this can fail and the migrations can be applied as they are (query 0).

### 0030, 0032 and 0033 (later, and they do drop things)

The issue names `0013` to `0015`, but later migrations are not additive either: `0030` and `0032` run `DROP TABLE ... CASCADE` on tables such as `mandates`, `bill_splits`, `back_office_settings`, `branch_hours`, `menu_item_translations`, `branch_counters` and `billing_notices`, and `0033` drops `staff_assignment_branches`. Their data is first copied into the merged columns (the schema reduction plan, `docs/schema-reduction-plan.md`), but a table that held rows is gone afterwards. Before applying them to a database that already has real data, take a Neon branch (below) and compare row counts of the dropped tables with what the merged columns hold. On an empty or test-only schema nothing is lost.

## Read-only checks

Run these as `kaleva_owner` against the main schema. They only read. Zero rows or `0` everywhere means safe.

```sql
-- 0. Are the 0012 tables empty? (If every count is 0, skip 1 to 6.)
select 'customer_consents' t, count(*) from kaleva.customer_consents union all
select 'loyalty_ledgers', count(*) from kaleva.loyalty_ledgers union all
select 'org_customers', count(*) from kaleva.org_customers union all
select 'expense_categories', count(*) from kaleva.expense_categories union all
select 'expense_entries', count(*) from kaleva.expense_entries union all
select 'ingredients', count(*) from kaleva.ingredients union all
select 'recipes', count(*) from kaleva.recipes union all
select 'stock_locations', count(*) from kaleva.stock_locations union all
select 'stock_movements', count(*) from kaleva.stock_movements;

-- 1. 0013: suspended_by must be null, 'billing' or 'platform'.
select id, suspended_by from kaleva.subscriptions
 where suspended_by is not null and suspended_by not in ('billing', 'platform');

-- 2. 0014: every expense_date must read as a date.
select id, expense_date from kaleva.expense_entries
 where expense_date !~ '^\d{4}-\d{2}-\d{2}$';

-- 3. 0014: no NULLs where NOT NULL is added.
select id from kaleva.ingredients where min_stock_threshold is null or cost_paise_per_unit is null;

-- 4. 0014: names that differ only by case.
select organization_id, lower(name), count(*) from kaleva.expense_categories group by 1, 2 having count(*) > 1;
select organization_id, lower(name), count(*) from kaleva.ingredients group by 1, 2 having count(*) > 1;

-- 5. 0014: rows that break the new checks.
select id from kaleva.expense_entries where amount_paise <= 0 or decided_by_id = created_by_id
  or approval_status not in ('not_required', 'pending', 'approved', 'rejected');
select id from kaleva.ingredients where unit not in ('g', 'kg', 'ml', 'l', 'pcs') or cost_paise_per_unit < 0 or min_stock_threshold < 0;
select id from kaleva.recipes where quantity_required <= 0;
select id from kaleva.stock_movements where quantity_change = 0
  or reason not in ('opening', 'purchase_receipt', 'order_consumed', 'order_restored', 'waste', 'adjustment', 'transfer_in', 'transfer_out');
select id from kaleva.customer_consents where purpose not in ('marketing_sms', 'receipt_whatsapp', 'loyalty');
select id from kaleva.loyalty_ledgers where points_change = 0
  or reason not in ('order_earned', 'reward_redeemed', 'manual_adjustment', 'bonus');
select id from kaleva.org_customers where loyalty_balance < 0;

-- 6. 0014: rows that point at another restaurant's customer or branch.
select c.id from kaleva.customer_consents c join kaleva.org_customers o on o.id = c.customer_id where o.organization_id <> c.organization_id;
select l.id from kaleva.loyalty_ledgers l join kaleva.org_customers o on o.id = l.customer_id where o.organization_id <> l.organization_id;
select e.id from kaleva.expense_entries e join kaleva.branches b on b.id = e.branch_id where b.organization_id <> e.organization_id;
select s.id from kaleva.stock_movements s join kaleva.branches b on b.id = s.branch_id where b.organization_id <> s.organization_id;
select s.id from kaleva.stock_locations s join kaleva.branches b on b.id = s.branch_id where b.organization_id <> s.organization_id;
```

Table and column names above are taken from the migrations. If a query reports a missing column, check the migration, because a later migration may have renamed it.

## Decision for the owner

| What the checks show | What to do |
|---|---|
| Every `0012` table is empty | Apply as they are. |
| Rows exist and queries 1 to 6 return nothing | Apply as they are. The type changes are lossless and the new rules hold. |
| A query returns rows | Do not apply. Fix those rows first with a reviewed one-off statement (for example, normalise a bad `expense_date`, rename a duplicate by case), or add a new data-safe migration. Never edit `0013` or `0014`: `migrateSchema` refuses a migration changed after it was applied. |
| A restaurant already runs on this schema and `0030` to `0033` are pending | Take a Neon branch first, then compare row counts of the tables they drop with the merged columns. |

Recommended safety net: create a Neon branch (a copy-on-write snapshot) of the database just before applying, so a surprise can be undone by pointing back at it. Never run `drop`, `truncate` or `alter` by hand on anything Kaleva did not create (CLAUDE.md).

## The runbook (F.1 to F.7)

Run on the owner's machine, where `.env` holds the Neon connection. Never print or paste a value from it.

1. **F.1** `pnpm db:setup` (creates roles and the schema, idempotent), then `pnpm db:verify` (checks that committed migrations were not changed), then the read-only checks above, then `pnpm db:migrate`. Expected: `schema kaleva: applied N`, then `+ <tag>` for each.
2. **F.2** Confirm the roles. As `kaleva_owner`:
   ```sql
   select rolname, rolbypassrls, rolsuper from pg_roles where rolname in ('kaleva_owner', 'kaleva_app');
   select count(*) from pg_tables where schemaname = 'kaleva' and not rowsecurity;
   ```
   `kaleva_app` must show `rolbypassrls = false` and `rolsuper = false`. The second count should be 0 for every table that holds restaurant data (a platform-only table may be listed, compare with `docs/schema.md`).
3. **F.3** `pnpm build`, then `pnpm start` against the main schema.
4. **F.4** `pnpm e2e` creates and drops its own schema, so it does not touch `kaleva`. For the real server, click through onboarding, a QR order, confirmation, the kitchen and a cash payment on a clearly marked test restaurant.
5. **F.5** `pnpm test:isolation` and `pnpm test:integration` also run in per-run `kt_` schemas. To check the main schema itself, sign in as two real test restaurants and confirm each cannot see the other's tables, menu or orders, and that a request carrying the other restaurant's id is refused.
6. **F.6** Remove only the test restaurant you created, through the product's own delete flow. Do not delete rows by hand.
7. **F.7** Record the result in `progress.md` (change F.1, F.2 and F.5 from `[!]` or `[~]` to `[x]`) and in the Handover table in `braindump.md`.

## What is still open

F.1, F.2 and F.5 stay `[!]` and `[~]` until the owner runs the steps above on the real database. This document does not change that.
