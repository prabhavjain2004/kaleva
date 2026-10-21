# HLD — Phase 0: Foundation

**What this phase decides:** how the system is shaped, how it is released and the conventions every module follows. **Depends on:** nothing. Requirements: `PRD_0.*` in [../prd.md](../prd.md).

IDs: `HLD_0.T.S`. Related: `Tech_0.*`, `UX_0.*`. Index: [README.md](./README.md).

---

## HLD_0.1 — System architecture

### HLD_0.1.1 — Modular monolith [Decided]
Kaleva is one Next.js application deployed as one unit, organised into domain modules with explicit boundaries. This keeps deployment, transactions and debugging simple while the product is young, and the boundaries allow a module to be extracted later if it ever has to be.

### HLD_0.1.2 — Modules
identity, tenancy, access (permissions), onboarding, menu, tables, public (landing and restaurant pages), customers, ordering, kitchen, realtime, billing, reporting, platform, subscriptions, inventory, crm. Each owns its tables and exposes a small service interface.

### HLD_0.1.3 — Dependency direction
Lower modules never import higher ones. Order from low to high: identity and tenancy → access → menu and tables → ordering → kitchen and billing → reporting. Cross-module data access goes through the owning module's service, never through its tables.

### HLD_0.1.4 — Source of truth [Decided]
PostgreSQL is the single authoritative store. Caches, realtime channels and job queues carry copies or hints, never the only copy of anything that matters.

### HLD_0.1.5 — Production from the first commit [Decided]
Kaleva is built as a production SaaS product from the start. There is no throwaway phase, so every feature meets the full quality gates from the first sprint of work.

---

## HLD_0.2 — Environments and release

### HLD_0.2.1 — Two branches [Decided]
`dev` and `main` are the only permanent branches. Work is committed directly to `dev`. No feature, release or hotfix branches.

### HLD_0.2.2 — Environment mapping [Decided]
`dev` is the development environment. `main` is production. There is no separate staging environment. If a pre-release environment is wanted later, it becomes a new decision.

### HLD_0.2.3 — Release process [Decided]
A pull request from `dev` into `main`, merged with a merge commit, with all required checks green. The merge deploys to production automatically.

### HLD_0.2.4 — Migration safety [Decided]
Database migrations run before the new version takes traffic and are backward compatible. Destructive changes take two releases.

---

## HLD_0.3 — Data conventions

### HLD_0.3.1 — Identifiers [Proposed]
UUIDv7 generated in the application. They sort by time, which keeps indexes efficient and lets pagination use them.

### HLD_0.3.2 — Money [Decided]
Integer paise everywhere. Rates are integer basis points. No floating-point arithmetic for money.

### HLD_0.3.3 — Time [Decided]
Stored in UTC. Shown in the outlet's timezone. Each outlet has a business-day cut-off so late-night trading counts toward the right day.

### HLD_0.3.4 — Tenancy columns [Decided]
Every tenant-owned row carries its organisation. Branch-owned rows also carry their branch.

### HLD_0.3.5 — Snapshots and ledgers [Decided]
Orders and bills copy the names, prices, modifiers and tax details in force when they were created. Menu changes never rewrite history. Financial, stock and audit records are append-only: corrections are new entries.

---

## HLD_0.4 — Testing strategy

### HLD_0.4.1 — Layers [Decided]
Unit tests for pure logic, integration tests against a real database, a tenant-isolation suite, and end-to-end tests for the main journeys.

### HLD_0.4.2 — Release gate [Decided]
The isolation suite and the other required checks must pass before anything reaches production.

### HLD_0.4.3 — Where coverage matters most
Pricing, billing, state machines and permissions. Quality there matters more than a global percentage.

### HLD_0.4.4 — Tests run on the real database engine [Decided]
Integration, isolation and end-to-end tests run on Neon itself, not on Docker or any local stand-in, so row-level security, roles and transactions behave exactly as in production. To keep the shared database safe, every run works in its own uniquely named schema and removes only what it created. No Docker or local database is used anywhere in the project.

---

## HLD_0.5 — Observability and errors

### HLD_0.5.1 — Principles
Structured logs, error reporting with release tags, health checks, and personal data redacted everywhere. Errors shown to people explain what to do. Internal details stay in logs.

---

## HLD_0.6 — Design system foundation

### HLD_0.6.1 — One system, two moods [Proposed]
One token system serves two feels: dense and efficient for staff screens, calm and spacious for customer and public pages. Restaurants can theme their public pages inside limits that protect readability. Details: `UX_0.6`.

---

## HLD_0.7 — Application conventions

### HLD_0.7.1 — Fail closed [Decided]
Whenever access cannot be proven, the answer is no. Unknown, revoked and cross-tenant identifiers all behave like "not found".

### HLD_0.7.2 — Idempotency [Decided]
Every operation that a client might retry (placing an order, recording a payment, webhooks) is safe to repeat.

### HLD_0.7.3 — Outbox [Decided]
State changes and the events they cause are written together. Delivery to realtime, email and jobs happens afterwards and can be retried.

### HLD_0.7.4 — Server is the authority [Decided]
Prices, availability, permissions and totals are decided on the server. The browser shows estimates and never decides.
