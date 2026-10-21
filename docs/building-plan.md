# Kaleva — Building Plan

> **Superseded.** This was the first sprint-based plan. Work is now organised by phases, topics and IDs. Use [progress.md](./progress.md) for tasks, and the [PRD](./prd.md), [tech-approach/](./tech-approach/README.md), [hld/](./hld/README.md) and [ui-ux/](./ui-ux/README.md) for details. Sprint numbers, "PRD section" references and the old role names below are out of date. This file is kept for history only. Do not build from it.

**Companion to:** [prd.md](./prd.md)
**Status:** Working plan — v1.0
**Hosting:** Neon (PostgreSQL) + Vercel
**First market:** India

This document turns the PRD into an executable build plan: confirmed decisions, stack, complete feature list by module, sprint order, data model order, state machines, permissions, testing gates and risks.

---

## 1. Confirmed decisions

These resolve the PRD's open decisions (section 27) that block Phase 1–3.

| # | Decision | Choice | Consequence |
|---|---|---|---|
| 1 | Order acceptance | **Staff confirms first (default)** | With the confirmation switch on, orders start as `pending_confirmation`. Kitchen tickets are created only on confirmation. Staff can reject with a reason. See 1a. |
| 2 | Multi-device table ordering | **Shared session ("room")** | The first submitted order creates the session. Anyone scanning the same table QR joins it. Every phone has its own scoped token and sees only that session. One bill for the table. |
| 1a | Order confirmation | **Admin switch per outlet, on by default** | When off, orders are accepted automatically and tickets are created at once. Admin-only setting, audited. PRD section 12.1. |
| 1b | Menu prices and tax | **Admin setting: include or exclude tax, default exclude** | Applies to new orders only. Existing bills keep their snapshot. Needs accountant review. |
| 1c | Customer menu language | **English only at launch** | |
| 2a | Session close | **Fully paid, or staff closes manually** | Never auto-closed for age. Staff close needs a permission and a reason. Closed sessions are kept, not deleted. |
| 2b | Ordering lock | **When the bill is requested** | Staff can unlock. |
| 2c | Joining | **Anyone who scans can join** | Staff confirmation of each order is the control. |
| 2d | Reopening | **Not allowed** | Closed sessions are view-only. Corrections use refund, void or adjustment entries. |
| 3 | Payments at launch | **Cash / manual only** | Online gateway is added in Phase 5. The payment schema is provider-agnostic from day one. |
| 4 | Service modes | **Dine-in only** | No takeaway or no-table ordering in the first release. |
| 5 | Database | **Neon Postgres** | Pooled URL for the app, direct URL for migrations. |
| 6 | Deployment | **Vercel** | Pro plan required before real restaurants (Hobby is non-commercial). |
| 7 | Access model | **Super Admin + restaurant Admin + permission-set Staff** | No fixed job roles. Admins build permission sets from a code-defined catalog and assign them to staff. |
| 8 | Admins and Owner | **Multiple Admins allowed, one flagged Owner** | Owner flag is used only for subscription, ownership transfer and org deletion. |
| 9 | Platform support | **Super Admin only** | No separate Support role in v1. Tenant data access needs a reason and is audited. |
| 10 | Product stance | **Production SaaS from the first commit** | No "pilot" or throwaway phase. Every sprint meets the full quality gates. |
| 11 | Git branches | **Two only: `dev` and `main`** | Work is committed directly to `dev`. No feature, release or hotfix branches. `dev` is the development environment and `main` is production. |
| 12 | Release process | **Pull request `dev` → `main`, merge commit, CI must pass** | Merging deploys to production automatically. Migrations run first and are backward compatible. `main` is protected. |

**Still open (decide before the module that needs them):**

- Can staff edit an order before confirming it (for example, swapping a sold-out item)? Recommended: yes, with the customer notified.
- Cancellation cutoff after preparation starts (before Sprint 5).
- Discount, refund, void and comp limits per permission set (before Sprint 7).
- GST and invoice format, to be reviewed by a chartered accountant (before Sprint 7).
- Subscription behaviour during active service (before Phase 5).
- Data retention, export and deletion commitments (before launch).

---

## 2. Recommended stack

| Layer | Choice | Notes |
|---|---|---|
| App | Next.js (App Router) + TypeScript (strict) | One codebase: dashboards, customer QR menu, APIs. |
| UI | Tailwind + shadcn/ui | Mobile-first for customer pages. |
| Client data | TanStack Query | Caching, polling and resync after reconnect. |
| Database | Neon Postgres | Branches: `main` (production), `dev` (development), plus a temporary branch per CI run. |
| ORM | Drizzle with `neon-serverless` Pool driver | `neon-http` cannot run interactive transactions, so do not use it. |
| Validation | Zod | Shared by forms and API. |
| Auth | Better Auth | Email/password, verification, DB sessions, revocation. |
| Tenant safety | Scoped data layer + Postgres RLS | Two layers. RLS uses `SET LOCAL app.org_id` inside each transaction. |
| Realtime | Ably (or Pusher) private channels | Events are refetch signals. The database is the source of truth. |
| Background jobs | Inngest | Outbox draining, retries, timeouts, notifications. |
| Rate limiting | Upstash Redis | Public QR endpoints, login, sensitive actions. |
| Files | Vercel Blob (private) | Menu images. R2 is a later option. |
| Email | Resend | Verification, invites, alerts. |
| Monitoring | Sentry + Vercel logs | |
| Tests | Vitest (against a Neon test branch) + Playwright | |
| CI | GitHub Actions | Lint, typecheck, tests, isolation suite, migration check. |
| Payments (later) | Razorpay | Added in Phase 5. |

**Neon + Vercel rules**

- Use the pooled connection string in the app and the direct one for migrations.
- Realtime cannot use SSE plus `LISTEN/NOTIFY` on Vercel. Publish to Ably after the database commit, and keep 3–5 second polling as the resync path.
- Put Neon and Vercel functions in the same region (Mumbai if available — verify).
- Turn scale-to-zero off on Neon for live restaurants to avoid cold starts.

**Not adding yet:** microservices, GraphQL, Kubernetes, a separate backend, Redis beyond rate limiting.

**Folder layout**

```
src/
  app/        (marketing) (auth) (dashboard) (customer) (platform) api/
  modules/    identity, tenancy, menu, tables, ordering, kitchen, billing, reporting, ...
    <module>/ schema.ts, service.ts, policies.ts, validators.ts, tests/
  lib/        db, auth, permissions, idempotency, outbox, realtime, money, audit
docs/         prd.md, building-plan.md, adr/
```

Modules talk to each other only through `service.ts`, never into another module's tables.

---

## 3. Complete feature list

Legend — Priority: P0 launch-critical, P1 important, P2 later. Sprint numbers refer to section 4.

### 3.1 Platform foundation

| Feature | Priority | Sprint |
|---|---|---|
| Registration, login, logout | P0 | 1 |
| Email verification | P0 | 1 |
| Password reset | P0 | 1 |
| Secure sessions with revocation | P0 | 1 |
| CSRF protection on cookie-authenticated writes | P0 | 1 |
| Rate limiting (login, public ordering, sensitive actions) | P0 | 1, 4 |
| Organisations and memberships (multi-org users) | P0 | 1 |
| Org switcher with membership revalidation | P0 | 1 |
| Branches | P0 | 1 |
| Super Admin role (platform) | P0 | 1 |
| Admin staff type (multiple per org, one flagged Owner) | P0 | 1 |
| Permission catalog in code and `can()` helper | P0 | 1 |
| Permission sets (create, edit, clone, delete) | P0 | 1 |
| Staff assignments (user + set + branches + optional stations) | P0 | 1 |
| Last-Admin protection and immediate permission changes | P0 | 1 |
| Scoped data layer (`TenantContext`) | P0 | 1 |
| Postgres RLS on tenant tables | P0 | 1 |
| Audit log | P0 | 1 |
| Idempotency records | P0 | 1 |
| Transactional outbox | P0 | 4–5 |
| Tenant-isolation negative test suite | P0 | 1, grows each sprint |
| Entitlement check stub (server-side) | P1 | 1 |

### 3.2 Onboarding and restaurant setup

| Feature | Priority | Sprint |
|---|---|---|
| Onboarding wizard with progress indicator, save and resume | P0 | 2 |
| Personalisation questions stored as an onboarding profile | P0 | 2 |
| Single-outlet mode (branch hidden) and multi-outlet mode (switcher shown) | P0 | 2 |
| "Add another outlet" with copy of settings and menu | P1 | 2 |
| Bulk table creation | P0 | 2 |
| Setup checklist on the dashboard for skipped steps | P0 | 2 |
| Live customer-menu and QR preview while building | P1 | 2–3 |
| Guided test order ("play both sides") | P0 | 6 |
| Onboarding funnel events and metrics | P1 | 2 |
| Business profile (name, address, GSTIN, contact, logo) | P0 | 2 |
| Branch creation and settings | P0 | 2 |
| Operating hours and ordering rules | P0 | 2 |
| Tax and service-charge configuration | P0 | 2 |
| Admin setting: menu prices include or exclude tax (default exclude, audited, new orders only) | P0 | 2 |
| Admin setting: "Staff confirm orders" switch (default on, audited, new orders only) | P0 | 2 |
| Order confirmation timeout setting (used only when the switch is on) | P0 | 2 |
| Floors / areas and tables | P0 | 2 |
| QR credential generation (hashed token, revocable, rotatable) | P0 | 2 |
| QR download / print sheet (PNG, PDF) | P0 | 2 |
| Staff invitations (single-use, expiring) | P0 | 2 |
| Starter permission-set templates (Branch Manager, Cashier, Waiter, Kitchen / Station) | P0 | 2 |
| Permission-set management screen with descriptions | P0 | 2 |
| Assign a permission set when inviting staff, without self-escalation | P0 | 2 |
| Test-order step and "go live" gate | P1 | 2, 6 |

### 3.3 Menu management

| Feature | Priority | Sprint |
|---|---|---|
| Categories and subcategories | P0 | 3 |
| Items with description and images | P0 | 3 |
| Variants, portions and sizes | P0 | 3 |
| Modifier groups and modifiers (required, min/max) | P0 | 3 |
| Preparation station assignment per item | P0 | 3 |
| Sold-out / availability toggle | P0 | 3 |
| Branch-specific price and availability overrides | P0 | 3 |
| Publish and preview | P0 | 3 |
| Menu change history | P1 | 3 |
| Time-based menus | P1 | 3 |
| Bulk CSV import / export | P1 | 3 |
| Server-side `priceCart()` (single pricing source of truth) | P0 | 3 |

### 3.4 Customer self-ordering

| Feature | Priority | Sprint |
|---|---|---|
| QR landing: validate token, branch, table and ordering hours | P0 | 4 |
| Anonymous scoped customer session token | P0 | 4 |
| Mobile menu with branding, categories, images | P0 | 4 |
| Item customisation (variants, add-ons, notes) | P0 | 4 |
| Cart and quantity management | P0 | 4 |
| Taxes and service charges shown on review | P0 | 4 |
| Idempotent order submission | P0 | 4 |
| Server-side re-pricing and availability check | P0 | 4 |
| "Waiting for the restaurant" screen | P0 | 4 |
| Live order progress | P0 | 6 |
| Additional orders in the same session | P0 | 4 |
| Multiple phones in one shared session | P0 | 4 |
| Waiter call | P0 | 6 |
| Bill request | P0 | 6 |
| Disabled table / closed session rejection | P0 | 4 |
| Optional customer account | P2 | Later |

### 3.5 Table sessions

| Feature | Priority | Sprint |
|---|---|---|
| Session created by the first submitted order (scanning alone creates nothing) | P0 | 4 |
| One non-closed session per table (partial unique index) | P0 | 4 |
| Transaction-safe concurrent first orders (one creates, others join) | P0 | 4 |
| Anyone scanning an active table QR joins the same session | P0 | 4 |
| Per-phone participant token with optional guest label | P0 | 4 |
| One shared bill for the whole session | P0 | 7 |
| Bill request (customer or staff) blocks new orders | P0 | 6 |
| Staff unlock ordering after a bill request | P0 | 6 |
| Auto-close with reason `paid` when the bill is fully paid | P0 | 7 |
| Block payment close while an order is pending confirmation | P0 | 7 |
| Manual close by staff (permission, reason, audit, unpaid amount recorded) | P0 | 6 |
| Stale-session alert to manager after N hours (never auto-close) | P1 | 6 |
| Auto-close with reason `no_billable_orders` | P1 | 7 |
| Customer thank-you screen and time-limited receipt link on close | P1 | 7 |
| Closed sessions are view-only (no reopen, no edits) | P0 | 7 |
| Corrections to closed sessions by refund, void or adjustment entries | P0 | 7 |
| Table status and active-session board | P0 | 6 |
| Session history (view only) | P1 | 6 |
| Table transfer to a free table with audit | P1 | 6 |
| Table merge (two sessions into one bill) | P2 | Later |

### 3.6 Order management

| Feature | Priority | Sprint |
|---|---|---|
| Order state machine with enforced transitions | P0 | 5 |
| Auto-accept path when the switch is off (order goes straight to `confirmed`, history shows "system") | P0 | 5 |
| Pending-orders inbox | P0 | 5 |
| Confirm, reject (with reason), edit-then-confirm | P0 | 5 |
| Unconfirmed-order timeout and manager escalation | P0 | 5 |
| Order status history (actor, time, reason) | P0 | 5 |
| Cancellation by state and permission | P0 | 5 |
| Staff-created orders | P1 | 5 |
| Order search and filters | P1 | 5 |
| Order detail view | P0 | 5 |
| Configurable order numbering | P1 | 5 |
| Price, name, modifier and tax snapshots on order lines | P0 | 4 |
| Completed orders cannot be silently edited | P0 | 5 |

### 3.7 Kitchen tickets and stations

| Feature | Priority | Sprint |
|---|---|---|
| Station configuration | P0 | 3 |
| Automatic ticket generation on confirmation (same transaction) | P0 | 5 |
| Station routing from item→station mapping | P0 | 5 |
| Live ticket queue per station | P0 | 5 |
| Ticket states: accepted, preparing, ready | P0 | 5 |
| Elapsed-time and priority indicators | P1 | 5 |
| Order is `ready` only when all tickets are done | P0 | 5 |
| Manager cross-station view | P0 | 5 |
| Ticket reassignment and exception handling | P1 | 6 |
| Ticket history | P1 | 5 |
| Duplicate-event protection | P0 | 5 |
| Permission- and station-based ticket authorisation | P0 | 5 |

### 3.8 Realtime and notifications

| Feature | Priority | Sprint |
|---|---|---|
| Authenticated Ably channel tokens scoped by org, branch and permissions | P0 | 6 |
| Outbox → Inngest → Ably publishing | P0 | 6 |
| Reconnect resync via refetch and polling | P0 | 6 |
| New-order, ticket, waiter-call and bill-request alerts | P0 | 6 |
| Customer status updates | P0 | 6 |
| Email notifications | P1 | 6 |
| SMS / WhatsApp | P2 | Later |

### 3.9 Billing and payments (cash / manual at launch)

| Feature | Priority | Sprint |
|---|---|---|
| Money helpers (integer paise) | P0 | 7 |
| Documented tax and discount calculation order | P0 | 7 |
| Bill preview and itemised bill | P0 | 7 |
| Consolidated table-session bill | P0 | 7 |
| Pricing and tax rule snapshot on the bill | P0 | 7 |
| Discounts, coupons, comps (permission limits, reason, audit) | P0 | 7 |
| Cash and manual payment recording | P0 | 7 |
| Partial payments | P1 | 7 |
| Split by item, person or amount | P1 | 7 |
| Double-settlement protection (row lock + unique constraints) | P0 | 7 |
| Receipts (print view and PDF) | P0 | 7 |
| Refunds and voids with audit | P0 | 7 |
| Settlement history | P0 | 7 |
| Reconciliation records | P1 | 7–8 |
| Online payments (Razorpay) with verified, idempotent webhooks | P1 | Phase 5 |

### 3.10 Restaurant administration and staff

| Feature | Priority | Sprint |
|---|---|---|
| Restaurant and branch settings | P0 | 2 |
| Staff accounts, branch and station assignment | P0 | 2 |
| Activate / deactivate staff and revoke sessions | P0 | 8 |
| Staff activity history | P1 | 8 |
| Daily closing report | P0 | 8 |
| Audit and transaction history views | P1 | 8 |
| Shifts and attendance | P2 | Later |

### 3.11 Reporting

| Feature | Priority | Sprint |
|---|---|---|
| Sales by date and branch | P0 | 8 |
| Orders by status | P0 | 8 |
| Item and category performance | P1 | 8 |
| Average order value | P1 | 8 |
| Discounts and cancellations | P1 | 8 |
| Cash vs. sales vs. outstanding | P0 | 8 |
| Refund and settlement report | P1 | 8 |
| Station preparation times | P1 | 8 |
| Peak ordering periods | P2 | Later |
| Authorised, audited CSV export | P1 | 8 |
| Multi-branch summary | P1 | Later |

### 3.12 Later phases (4–5)

| Module | Contents | Phase |
|---|---|---|
| Subscriptions and entitlements | Plans, trials, checkout, renewal, upgrade/downgrade, usage tracking, invoices, suspension and reactivation, server-side limit enforcement | 5 |
| Online payments | Razorpay checkout, webhook verification, reconciliation | 5 |
| Platform admin console | Tenant directory, suspension, audited support access, feature flags, health and usage | 5 |
| Inventory | Ingredients, units, opening stock, receipts, adjustments, wastage, low-stock alerts, valuation, recipes, theoretical consumption, branch transfers | 4 |
| Suppliers, purchases, expenses | Supplier directory, purchase orders, receiving, supplier invoices, expense categories and documents | 4 |
| Customer CRM and loyalty | Optional profiles, consent, feedback, coupons, loyalty points, retention metrics | 5 |
| Printing | Physical KOT and receipt printers | 5 |
| Integrations | Accounting export, approved providers. **Zomato is out of scope.** | 5 |

---

## 4. Sprint plan

Each sprint is about 1–2 weeks and ends with something demonstrable. A feature is not done without its tests (section 8).

### Sprint 0 — Foundation
- Next.js, TypeScript strict, Tailwind, shadcn/ui, pnpm, ESLint, Prettier.
- Git: exactly two branches, `dev` and `main` (PRD section 22.1). Set `dev` as the GitHub default branch. Protect `main`: pull requests from `dev` only, required checks, no force push, no deletion. Block force push and deletion on `dev`.
- Neon project with a `main` (production) branch and a `dev` branch. CI creates a temporary Neon branch for each run and deletes it afterwards. Drizzle on the Pool driver. Pooled URL for the app, direct URL for migrations.
- Vercel project linked to GitHub: `main` deploys to production and `dev` deploys to a stable development URL. Environment variables and secrets are set separately for each environment.
- GitHub Actions on every push to `dev` and every pull request into `main`: lint, typecheck, unit and integration tests, tenant-isolation suite, migration check, end-to-end smoke test.
- Automatic production deploy on merge to `main`, with migrations run first and written to be backward compatible.
- Vitest against the temporary CI database branch. Playwright set up.
- Sentry, `/api/health`, Zod env validation that fails the build on missing secrets.
- ADRs in `docs/adr/`: tenancy, auth, money, IDs, realtime.

**Done when:** a push to `dev` deploys to the development URL, CI is green, a migration runs on the development database, and a pull request from `dev` into `main` deploys to production.

### Sprint 1 — Auth and tenancy core
- Better Auth: signup, verification, login, reset, sessions, revocation.
- Tables: users, sessions, organizations, organization_memberships (Admin or Staff, Owner flag), branches, permission_sets, permission_set_items, staff_assignments, invitations, audit_logs, idempotency_records.
- Scoped data layer driven by `TenantContext`, derived from the session and never from the request body.
- RLS on all tenant tables. Permission catalog in code, `can()`, permission sets and staff assignments, with last-Admin protection.
- Org switcher with revalidation.

**Done when:** the tenant-isolation suite exists and runs in CI.

### Sprint 2 — Onboarding and restaurant setup
- Personalised onboarding wizard (design in [onboarding-ux.md](./onboarding-ux.md)): about 8 questions, single-outlet and multi-outlet modes, save and resume, setup checklist, live menu and QR preview, guided test order.
- Business profile, branch settings, hours, taxes, confirmation timeout.
- Admin settings page with the "Staff confirm orders" switch and the include/exclude tax choice (PRD section 12.1).
- Floors, tables, QR credentials, QR print sheet.
- Starter permission-set templates and the permission-set management screen.
- Staff invitations that assign a permission set, branch scope and optional stations.

### Sprint 3 — Menu
- Categories, items, variants, modifier groups, stations, images.
- Branch overrides, publish and preview, history, CSV import/export.
- `priceCart()` with extensive unit tests.

**Phase 1 gate:** two test tenants fully configured with no cross-tenant access.

### Sprint 4 — Customer ordering
- QR landing, scoped customer sessions, shared table sessions.
- Mobile menu, customisation, cart, review, submit.
- `POST /orders` with idempotency key, server re-pricing, snapshots.
- Order created as `pending_confirmation`. Rate limits on public endpoints.

### Sprint 5 — Confirmation and kitchen
- State machines as transition tables for order, ticket and table session.
- Pending inbox, confirm, reject, edit-then-confirm. When the confirmation switch is off, orders are accepted automatically and tickets are created at once.
- Confirmation creates tickets and an outbox event in one transaction.
- Station queues, manager view, order-ready rule, timeout escalation job.

### Sprint 6 — Realtime and service
- Ably channel auth, outbox → Inngest → Ably, resync.
- Customer live status, waiter calls, bill requests, table board.
- Cancellations, reassignment, table transfer, email notifications.

**Phase 2 gate:** Playwright end-to-end — scan → order → confirm → kitchen → ready → served, with two phones in one session.

### Sprint 7 — Billing
- Money helpers and tax/discount order, bill preview and consolidated bills.
- Discounts, comps and voids with permission-set limits and audit.
- Cash/manual payments, partial and split payments, double-settlement protection.
- Receipts, refunds, settlement history, automatic session close on full payment, and view-only closed sessions.

### Sprint 8 — Daily operations and reports
- Staff deactivation and session revocation, activity history.
- Daily close, core reports, audited CSV export, reconciliation checks.

**Phase 3 gate:** simulate a full service day on a tenant in the development environment and reconcile to zero difference. Then release to production.

---

## 5. State machines

**Order:** `pending_confirmation → confirmed → in_preparation → ready → served → settled`
Exits: `rejected` (from pending only), `cancelled` (allowed until preparation starts, with reason and audit).

**Ticket:** `queued → accepted → preparing → ready` (plus `cancelled`). Ticket status stays separate from order status. The order becomes `ready` only when every required ticket is `ready`.

**Table session:** `open → bill_requested → closed`. `bill_requested` blocks new orders, and staff can unlock it back to `open`. `closed` records a reason: `paid`, `staff_closed` (with a required reason) or `no_billable_orders`. A closed session is view-only and cannot be reopened. Corrections are refund, void or adjustment entries. Full rules: PRD section 10.

**Payment / bill:** `open → partially_paid → paid` (plus `void`, `refunded`, `partially_refunded`).

Every sensitive transition records actor, time and reason. Illegal transitions throw.

---

## 6. Users and permission sets

Full specification: PRD section 5.

| Who | Scope | Access |
|---|---|---|
| Super Admin (NexGen FC) | Platform | Tenants, plans, entitlements, health, feature flags. Access to tenant data needs a reason and is audited. The only platform role. |
| Admin | Organisation | Every permission. Several Admins are allowed. One is flagged Owner (subscription, ownership transfer, org deletion). |
| Staff | Branch (and optional station) | Exactly the permissions in the permission set assigned to them. |
| Customer | Table session | Browse, order, view own session, request service. Not a login user. |

**How staff access works**

- **Permission catalog:** defined in code as a typed constant (for example `billing.view`, `billing.manage`, `orders.confirm`). Restaurants cannot add permissions.
- **Permission sets:** per-organisation data. An Admin names a set, adds a short description and picks catalog permissions, with optional limits such as a maximum discount percentage.
- **Starter templates:** Branch Manager, Cashier, Waiter, Kitchen / Station, Inventory Manager. Admins can use, clone or replace them.
- **Staff assignment:** `user + permission set + branch scope + optional station scope`. The same user can hold different sets at different branches.
- **Enforcement:** server side, on every request, through `can()`. Permissions are never cached in the session, so changes apply immediately.
- **UI:** the landing screen and navigation come from the user's permissions, not from a role name.
- **Guardrails:** no self-escalation, an organisation always keeps at least one active Admin, sensitive permissions (refunds, voids, comps, discounts, closing or transferring sessions) are separate, and every permission-set or assignment change is audited.

---

## 7. Data model build order

| Sprint | Entities |
|---|---|
| 1 | users, sessions, organizations, organization_memberships, branches, permission_sets, permission_set_items, staff_assignments, invitations, audit_logs, idempotency_records |
| 2 | branch_settings, tax_configurations, floors, tables, qr_credentials |
| 3 | menus, categories, items, variants, modifier_groups, modifiers, preparation_stations, station_assignments, branch overrides, menu history |
| 4 | table_sessions (status, close reason, closed_by), session_participants, customer_sessions, orders, order_lines, order_status_history |
| 5 | preparation_tickets, ticket_status_history, outbox_events |
| 6 | waiter_requests, bill_requests, notifications |
| 7 | bills, bill_lines, discounts, payments, refunds, settlements, reconciliation_records |
| Later | plans, subscriptions, entitlements, usage_records, customers, ingredients, recipes, stock_locations, stock_movements, suppliers, purchase_orders, expenses, loyalty_transactions, integration_connections, external_id_mappings |

Rules: UUIDv7 primary keys. Every tenant table has `organization_id`, and branch-owned tables also have `branch_id`. Money is stored as integer paise. Each entity needs a documented owner, access policy and lifecycle before its migration is written.

---

## 8. Quality gates

A feature is done only when it has:

- Approved business logic and explicit acceptance criteria.
- Server-side validation, authorisation and tenant/branch scoping.
- Migrations reviewed before they are merged into `main`, and written to be backward compatible.
- Unit and integration tests.
- Negative permission tests added to the isolation suite.
- Concurrency and idempotency tests where relevant.
- Loading, empty and error states.
- Audit events for sensitive actions.
- Updated documentation.
- Verified behaviour in the development environment before release to `main`.

**CI blocks deploys** if the isolation suite, typecheck, lint or tests fail.

**Highest-risk areas to test first:** `priceCart()`, state machines, shared table sessions, idempotent order creation, double settlement, tenant isolation.

---

## 9. Non-functional requirements

- **Security:** CSRF protection, rate limiting, input validation, private file access, verified webhooks (later), dependency scanning, secrets never in source control.
- **Reliability:** Orders and tickets created transactionally. Retries are safe through idempotency. Failed jobs are recoverable and observable.
- **Environments:** development (`dev` branch) and production (`main` branch) kept separate, with separate databases and secrets. Production never receives test data.
- **Backups:** Neon point-in-time recovery enabled, and a restore tested before the first production release.
- **Observability:** Sentry errors, structured logs, alerts on failed jobs and failed order creation.
- **Performance targets (monitored in production):** QR menu loads in under 3 seconds on mobile 4G; order submit-to-inbox under 3 seconds.
- **Compliance:** GST/invoice format reviewed by a CA, a privacy policy, and data retention and deletion terms before launch.

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Pricing or state-machine bugs damage trust | Test-first, single `priceCart()`, transition tables |
| Tenant data leak | Two enforcement layers (scoped layer + RLS) and a CI isolation suite |
| Neon cold starts during service | Paid plan, scale-to-zero off |
| Realtime unreliability on serverless | Ably plus polling resync, with the database as the source of truth |
| Unattended pending orders at busy times | Timeout escalation, loud alerts, and the Admin switch to turn confirmation off for outlets that do not want it |
| Scope creep into inventory and loyalty | Phase 4–5 tables not created before the Phase 3 release |
| GST errors | CA review before Sprint 7 ships |

---

## 11. Immediate next steps

1. Commit the PRD and this plan to `dev`, create `main`, and set up branch protection.
2. Run Sprint 0: scaffold, Neon, Vercel, CI.
3. Write the first ADRs.
4. Build the tenant-isolation harness before any feature code.
