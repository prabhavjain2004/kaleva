# Kaleva — Tech Approach

This folder holds every technical approach for Kaleva, written phase by phase. It is information, not a task list. The tasks that agents carry out live in [../progress.md](../progress.md), and each task points back here by ID.

## ID scheme

Every item has a three-part ID: **`Tech_P.T.S`**

| Part | Meaning | Example |
|---|---|---|
| `P` | Phase number | `Tech_4.…` is Phase 4 |
| `T` | Topic inside that phase | `Tech_4.5.…` is topic 5 of Phase 4 |
| `S` | Item inside that topic | `Tech_4.5.2` is item 2 of that topic |

Rules:
- **IDs are stable.** An ID is never renumbered or reused. A removed item is marked `Retired` and keeps its number.
- **Topic numbers match across all three sets.** `Tech_4.5`, `HLD_4.5` and `UX_4.5` all cover the same topic: customer identity. A set that has nothing to say about a topic simply skips that number.
- **Cross-references use IDs**, for example `HLD_1.3.1` or `UX_4.7.2`. Never refer to "the section above".
- **Status words** appear in square brackets where it matters: `[Decided]` is settled, `[Proposed]` is a recommendation waiting for confirmation, `[Future scope]` is designed but must not be built yet.

Related sets:
- High-level design decisions: [../hld/README.md](../hld/README.md) (`HLD_P.T.S`)
- UI and UX decisions: [../ui-ux/README.md](../ui-ux/README.md) (`UX_P.T.S`)
- Product requirements: [../prd.md](../prd.md)

## Phases and topics

| Phase | Title | File |
|---|---|---|
| 0 | Foundation | [phase-0-foundation.md](./phase-0-foundation.md) |
| 1 | Identity, tenancy and access | [phase-1-identity-tenancy-access.md](./phase-1-identity-tenancy-access.md) |
| 2 | Restaurant setup and onboarding | [phase-2-setup-onboarding.md](./phase-2-setup-onboarding.md) |
| 3 | Menu | [phase-3-menu.md](./phase-3-menu.md) |
| 4 | Public site and customer ordering | [phase-4-public-ordering.md](./phase-4-public-ordering.md) |
| 5 | Confirmation, kitchen and service | [phase-5-kitchen-service.md](./phase-5-kitchen-service.md) |
| 6 | Billing and payments | [phase-6-billing-payments.md](./phase-6-billing-payments.md) |
| 7 | Reports and daily operations | [phase-7-reports-operations.md](./phase-7-reports-operations.md) |
| 8 | Platform admin and subscriptions | [phase-8-platform-subscriptions.md](./phase-8-platform-subscriptions.md) |
| 9 | Back office and expansion | [phase-9-back-office-expansion.md](./phase-9-back-office-expansion.md) |

### Topic map (same numbers in `Tech_`, `HLD_`, `UX_` and `progress.md`)

**Phase 0 — Foundation**
0.1 Repository, tooling and conventions · 0.2 Environments, branches and deployment · 0.3 Database platform and migrations · 0.4 CI/CD and quality gates · 0.5 Observability, configuration and errors · 0.6 Design system foundation · 0.7 Application conventions

**Phase 1 — Identity, tenancy and access**
1.1 Staff authentication · 1.2 Organisations, branches and memberships · 1.3 Tenant isolation enforcement · 1.4 Permission catalog, sets and assignments · 1.5 Staff invitations and management · 1.6 Platform Super Admin and audited access · 1.7 Audit logging · 1.8 Rate limiting and security baseline

**Phase 2 — Restaurant setup and onboarding**
2.1 Onboarding wizard and profile · 2.2 Outlet settings · 2.3 Restaurant public identity · 2.4 Tables, areas and QR credentials · 2.5 Preparation stations · 2.6 Taxes and service charge · 2.7 Go-live checklist

**Phase 3 — Menu**
3.1 Menu data model · 3.2 Branch overrides, availability and schedules · 3.3 Images and file storage · 3.4 Publishing, preview and history · 3.5 Import and export · 3.6 Pricing engine · 3.7 Featured dishes

**Phase 4 — Public site and customer ordering**
4.1 Public routing and URL structure · 4.2 Landing page and staff sign-in entry · 4.3 Restaurant public page · 4.4 QR scanning and table context · 4.5 Customer identity · 4.6 Table sessions · 4.7 Cart, checkout and order creation · 4.8 Customer order tracking

**Phase 5 — Confirmation, kitchen and service**
5.1 Order state machine and confirmation switch · 5.2 Pending-orders inbox · 5.3 Tickets and station routing · 5.4 Boards and dashboards · 5.5 Realtime and outbox · 5.6 Waiter calls, bill requests and notifications · 5.7 Cancellations and exceptions · 5.8 Table board, transfer and manual close

**Phase 6 — Billing and payments**
6.1 Money and tax engine · 6.2 Bills · 6.3 Discounts, comps and voids · 6.4 Payments · 6.5 Session close rules · 6.6 Receipts and invoices · 6.7 Refunds and corrections · 6.8 Reconciliation

**Phase 7 — Reports and daily operations**
7.1 Reporting definitions and data model · 7.2 Daily closing · 7.3 Reports · 7.4 Exports · 7.5 Staff activity and operations polish · 7.6 Email notifications and jobs

**Phase 8 — Platform admin and subscriptions**
8.1 Platform admin console · 8.2 Plans, subscriptions and entitlements · 8.3 Subscription billing and webhooks · 8.4 Online customer payments · 8.5 Usage tracking and limits · 8.6 Tenant lifecycle

**Phase 9 — Back office and expansion**
9.1 Inventory · 9.2 Suppliers and purchase orders · 9.3 Expenses · 9.4 Customer CRM and loyalty · 9.5 Printer integrations · 9.6 Third-party integrations · 9.7 Multi-language · 9.8 Customer phone OTP verification [Future scope]

## Stack in one place

Next.js (App Router) and TypeScript strict · pnpm · Tailwind CSS and shadcn/ui · TanStack Query · PostgreSQL on Neon · Drizzle ORM (`neon-serverless` Pool) · Zod · Better Auth (staff) · Ably (realtime) · Inngest (jobs) · Upstash Redis (rate limits) · Vercel Blob (files) · Resend (email) · Sentry · Vitest and Playwright · GitHub Actions · Vercel hosting.

Git: two branches only, `dev` (development) and `main` (production). See [phase-0-foundation.md](./phase-0-foundation.md) `Tech_0.2`.
