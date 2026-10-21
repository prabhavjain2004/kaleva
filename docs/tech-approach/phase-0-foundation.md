# Tech Approach — Phase 0: Foundation

**What this phase delivers:** the project, environments, CI and shared conventions every later phase relies on. **Depends on:** nothing. Requirements: `PRD_0.*` in [../prd.md](../prd.md).

IDs: `Tech_0.T.S`. Related: `HLD_0.*`, `UX_0.*`. Index: [README.md](./README.md).

---

## Tech_0.1 — Repository, tooling and conventions

### Tech_0.1.1 — Stack and versions
- Node.js current LTS, pnpm as the only package manager, Next.js App Router, React, TypeScript.
- Pin exact versions at project creation and commit the lockfile. The Node version is recorded in `.nvmrc` and `engines`.
- TypeScript is strict, with `noUncheckedIndexedAccess` and `noImplicitOverride` turned on. Path alias `@/` maps to `src/`.

### Tech_0.1.2 — Folder layout
```
src/
  app/        route groups: (marketing) (auth) (staff) (customer) (platform) (public), api/
  modules/    one folder per domain module
    <module>/ schema.ts, service.ts, policies.ts, validators.ts, events.ts, index.ts, tests/
  components/ ui/ (shadcn), shared/, per-feature components
  lib/        db, auth, permissions, idempotency, outbox, realtime, money, audit, env, logger
drizzle/      generated migrations
docs/         this documentation
```
- `app/` contains routing and thin handlers only. Business logic lives in `modules/*/service.ts`.

### Tech_0.1.3 — Module boundaries
- A module exposes its public API only through `index.ts`. Other modules import from `@/modules/<name>` and never from its internal files.
- A module's tables are written and read only by its own service. Another module needing that data calls the owning module's service.
- Enforced in CI with an ESLint restricted-imports rule (or dependency-cruiser) and a failing check on violations.
- `lib/db` is the only place allowed to import the raw database client (see `Tech_1.3.2`).

### Tech_0.1.4 — Code style
- ESLint and Prettier. Files are kebab-case, types PascalCase, database columns snake_case.
- Conventional Commits are recommended for readable history. Commits go straight to `dev` (see `Tech_0.2.1`).
- No dead code and no commented-out code is merged.

---

## Tech_0.2 — Environments, branches and deployment

### Tech_0.2.1 — Git branches and protection [Decided]
- Exactly two permanent branches: `dev` and `main`. Set `dev` as the default branch on GitHub.
- `main` ruleset: pull request required from `dev`, required status checks (see `Tech_0.4.3`), merge commit only (squash and rebase disabled), no force push, no deletion, no direct push.
- `dev` ruleset: no force push, no deletion.
- Work is committed directly to `dev`. A production fix goes through `dev` and a pull request, with no hotfix branches.

### Tech_0.2.2 — Vercel projects
- One Vercel project connected to the GitHub repository. Production branch is `main`.
- `dev` deploys as a branch deployment with a fixed alias such as `dev.<domain>`.
- Environment variables are scoped per environment: Production (used by `main`) and Preview (used by `dev`). Secrets are never shared between the two.
- Vercel Pro is required before real restaurants use the product, because the Hobby plan is non-commercial.

### Tech_0.2.3 — Neon projects and roles
- One Neon project with a `main` branch for production and a `dev` branch for development. Tests do not use a separate branch. They run in per-run schemas inside the development database (see `Tech_0.4.1`).
- Two connection strings per environment: pooled for the running app, direct for migrations.
- Two database roles:
  - `kaleva_owner` runs migrations and owns the tables.
  - `kaleva_app` is the runtime role. It does not own tables and does not have `BYPASSRLS`. Row-level security applies to it (see `Tech_1.3.3`).
- Production uses a region close to India (Mumbai if the plan offers it; verify when creating the project) and has scale-to-zero turned off.

### Tech_0.2.4 — Domains and routing
- The apex domain serves the landing page and public restaurant pages. Staff use `/app`, super admins use `/platform`, restaurants live at `/{handle}`. No wildcard subdomains are needed.
- TLS is provided by Vercel. The `www` host redirects to the apex.

### Tech_0.2.5 — Secrets and configuration
- `.env.local` is git-ignored. `.env.example` lists every variable with a description and no values.
- Real values exist only in Vercel and in the GitHub Actions secret store.
- The app refuses to start when a required variable is missing (see `Tech_0.5.1`).

---

## Tech_0.3 — Database platform and migrations

### Tech_0.3.1 — Drizzle setup
- Use `drizzle-orm/neon-serverless` with the WebSocket `Pool`. Interactive transactions are required for orders, billing and row-level security, and the HTTP driver cannot run them.
- Where the runtime needs it, configure a WebSocket constructor for the driver.
- Each module owns a `schema.ts`. The Drizzle config collects them with a glob.

### Tech_0.3.2 — Migration policy
- Migrations are generated on `dev`, reviewed in the diff and committed. `drizzle-kit push` is not used. Schema changes always go through generated, committed migrations.
- They run against the direct connection string: on the `dev` deploy for the development database, and on the `main` deploy for production, before the new app version receives traffic.
- Migrations are backward compatible. Add first, switch code, remove in a later release. A destructive change takes two releases.
- A CI step checks that the schema in code and the committed migrations agree.

### Tech_0.3.3 — Schema conventions
- Primary keys are UUIDv7 generated in the application and stored as `uuid`.
- Every row has `created_at` and `updated_at` as `timestamptz`.
- Every tenant table has `organization_id`. Branch-owned tables also have `branch_id`.
- Money is an integer number of paise. Rates are integers in basis points (500 = 5%).
- Enumerations are `text` columns with check constraints, which are easier to evolve than Postgres enums.
- Soft deletion uses `archived_at` only where history matters. Financial and audit rows are never deleted.

### Tech_0.3.4 — Development database and seed data [Decided]
- There is no Docker and no local database. Development and all tests use the Neon database configured in `.env` (see `Tech_0.4.1` for how tests stay isolated).
- Connection settings live in `.env`, which is never read aloud, printed or committed. New secrets generated during development go in `.env.local`, which is also git-ignored. `.env.example` lists names only.
- A seed script creates two demo tenants for isolation tests. It writes only into a per-run test schema, never into the main application schema.
- Before any release, confirm that the database in `.env` is the development database and create a separate production branch with its own settings.

---

## Tech_0.4 — CI/CD and quality gates

### Tech_0.4.1 — Workflows
- `ci` runs on every push to `dev` and every pull request into `main`: install with pnpm cache, lint, typecheck, unit tests, integration tests, isolation suite, migration check, build.
- **Tests run on Neon itself, in per-run schemas [Decided].** Every test run, and every parallel test worker, creates a uniquely named schema inside the Neon development database, applies the migrations into it, runs, and then drops only that schema. Tests never read or write any other schema, and never drop, truncate or alter anything they did not create in that run.
- The roles `kaleva_owner` and `kaleva_app` are created once with idempotent SQL over the direct connection. Isolation and row-level-security tests run as `kaleva_app`, which does not own tables and has no `BYPASSRLS`.
- When a Neon API key is available in CI, the per-run schema may be replaced by a temporary Neon branch that is deleted afterwards. This is an optional improvement, not a requirement.
- `e2e` runs the Playwright smoke suite against the `dev` deployment, and against the preview of a pull request into `main`.

### Tech_0.4.2 — Test layers
- Unit tests for pure logic such as pricing, money, state machines and permission evaluation.
- Integration tests for services against a real Postgres, including concurrency and idempotency cases.
- The tenant-isolation suite (see `Tech_1.3.5`).
- Playwright end-to-end tests for the golden flows.

### Tech_0.4.3 — Required checks for `main`
- lint, typecheck, unit, integration, isolation suite, migration check, build, e2e smoke.
- Coverage is enforced as a high threshold on the critical modules (pricing, billing, state machines, permissions), not as one global number.

### Tech_0.4.4 — Dependency and security scanning
- Dependabot for updates, `pnpm audit` in CI, GitHub secret scanning and push protection turned on.

---

## Tech_0.5 — Observability, configuration and errors

### Tech_0.5.1 — Environment validation
- `src/lib/env.ts` parses `process.env` with Zod, split into server and client schemas. The build fails when a variable is missing or malformed.

### Tech_0.5.2 — Error model
- A typed `AppError` carries a stable `code`, an HTTP status and a safe public message. Handlers map it to a response. Unknown errors become a generic 500, with details only in logs.

### Tech_0.5.3 — Logging
- Structured JSON logs (pino) with `requestId`, `orgId`, `branchId` and `userId` where known.
- Phone numbers, emails and tokens are never logged in full. A redaction helper masks them.

### Tech_0.5.4 — Error reporting
- Sentry on client and server, tagged with the environment and the git commit. Source maps are uploaded at build. Personal data is scrubbed before sending.

### Tech_0.5.5 — Health checks
- `/api/health` reports the app is up. `/api/health/db` runs a trivial query. An external uptime monitor watches both in production.

---

## Tech_0.6 — Design system foundation

### Tech_0.6.1 — Tailwind and shadcn/ui
- Tailwind CSS with design tokens defined as CSS variables in `globals.css` in three layers: primitive, semantic, component. See `UX_0.6.1`.
- shadcn/ui components are copied into `src/components/ui` and owned by the project.

### Tech_0.6.2 — Fonts
- Loaded with `next/font`, self-hosted, with `display: swap` and only the weights in use. Families are listed in `UX_0.6.3`.

### Tech_0.6.3 — Theming
- The staff app supports light and dark. Public restaurant pages apply a validated restaurant theme by injecting CSS variables on the page root (see `Tech_2.3.3` and `UX_0.6.5`).

### Tech_0.6.4 — Icons
- `lucide-react`, imported per icon. No emoji as icons.

### Tech_0.6.5 — Component gallery
- A `/dev/ui` route listing every shared component and its states. It exists in the development environment only and returns 404 in production.

---

## Tech_0.7 — Application conventions

### Tech_0.7.1 — API style
- Server Actions for authenticated staff mutations. Route Handlers for public and customer endpoints, webhooks, realtime token issuing and file exports.
- Every Server Action is treated like a public endpoint: it authenticates and authorises inside the action itself.

### Tech_0.7.2 — Request pipeline
Parse input → authenticate → resolve tenant context → authorise with `can()` → validate with Zod → run the service in a transaction → write audit → write outbox event → respond.

### Tech_0.7.3 — Idempotency helper
- `withIdempotency(scope, key, handler)` backed by the `idempotency_records` table. A repeated key returns the stored response. The record stores a hash of the request, and a repeated key with a different request is rejected.

### Tech_0.7.4 — Outbox helper
- `emitEvent(tx, event)` inserts into `outbox_events` in the caller's transaction. Delivery is described in `Tech_5.5`.

### Tech_0.7.5 — Pagination and filtering
- Cursor pagination on `(created_at, id)` with a maximum page size. Filters are validated by Zod and mapped to indexed columns.

### Tech_0.7.6 — Time
- Store UTC. Show times in the branch's timezone. Each branch has a business-day cut-off for reports and order numbering.

### Tech_0.7.7 — Next.js performance rules
- Follow the Vercel React best-practice rules: avoid request waterfalls, fetch independent data in parallel, deduplicate with `React.cache`, pass minimal data to client components, import directly instead of through barrel files, and load heavy components dynamically.
