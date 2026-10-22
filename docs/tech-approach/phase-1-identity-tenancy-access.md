# Tech Approach — Phase 1: Identity, tenancy and access

**What this phase delivers:** sign-in, organisations and outlets, tenant isolation, permission sets, staff management, Super Admin access and the audit trail. **Depends on:** Phase 0. Requirements: `PRD_1.*` in [../prd.md](../prd.md).

IDs: `Tech_1.T.S`. Related: `HLD_1.*`, `UX_1.*`. Index: [README.md](./README.md).

---

## Tech_1.1 — Staff authentication

### Tech_1.1.1 — Library and flows
- Better Auth for core identity: email and password sign-up, sign-in, sessions. Drizzle adapter. Passwords are hashed by the library's default (scrypt).
- Tables: `users`, `accounts`, `sessions`, `verifications`.

### Tech_1.1.2 — Email verification and password reset
- Links sent through Resend. Tokens are single-use, expire (verification 24 hours, reset 1 hour) and are stored hashed.
- Responses never reveal whether an email is registered.

### Tech_1.1.3 — Sessions
- Cookies are `httpOnly`, `secure`, `sameSite=lax`, with the `__Host-` prefix where possible. Sessions live in the database so they can be revoked.
- Idle and absolute timeouts are configurable. Kitchen and counter devices need long sessions, so a session for a user whose permission set holds only station permissions can use a longer timeout.

### Tech_1.1.4 — CSRF
- `sameSite=lax` plus an `Origin` check on every mutating Route Handler. Server Actions use Next.js's built-in origin check.

### Tech_1.1.5 — Separate realms
- Staff, platform admin and customer participant identities use different cookies, session stores and middleware. A token from one realm is never accepted in another.

### Tech_1.1.6 — Organisation plugin decision [Proposed]
- Tenancy and permissions use custom tables (see `Tech_1.2` and `Tech_1.4`) instead of Better Auth's organisation plugin, because permission sets with branch and station scope do not map cleanly to its role model. Re-check the plugin when this phase starts, and record the final choice in an ADR.

---

## Tech_1.2 — Organisations, branches and memberships

### Tech_1.2.1 — Tables
- `organizations` (name, owner reference, `outlet_mode`, onboarding fields).
- `branches` (`organization_id`, name, timezone, address fields, status).
- `organization_memberships` (`user_id`, `organization_id`, `kind` = `admin` or `staff`, `is_owner`, `status`). Unique on user and organisation. A partial unique index allows only one owner per organisation.

### Tech_1.2.2 — Active organisation
- The active organisation is stored server-side on the session and checked against an active membership on every request. Switching organisation is a server action that revalidates the membership.

---

## Tech_1.3 — Tenant isolation enforcement

### Tech_1.3.1 — Tenant context
- `requireTenantContext()` builds a `TenantContext { userId, orgId, kind, isOwner, assignments[] }` from the session, the membership and the staff assignments. It never reads an organisation or branch from the request body, query or headers.

### Tech_1.3.2 — Scoped data layer
- `db.forTenant(ctx, fn)` opens a transaction and sets `app.org_id` and `app.branch_ids` with `set_config(..., true)`. Repositories receive only that transaction handle.
- A lint rule forbids importing the raw client outside `lib/db`.

### Tech_1.3.3 — Row-level security
- Every table with `organization_id` has RLS enabled and forced, with a policy comparing `organization_id` to `current_setting('app.org_id')`.
- The runtime role has no `BYPASSRLS`. A migration template adds the policy, and a test introspects the catalog to prove that every tenant table has one.

### Tech_1.3.4 — Branch scoping
- Branch-owned tables add a policy on `branch_id` against `app.branch_ids`. Admins receive every branch of the organisation, staff receive the branches in their assignments.

### Tech_1.3.5 — Isolation test suite [Decided]
- Seeds two tenants. A registry lists every Server Action, Route Handler and service function. For each one the suite tries tenant B credentials against tenant A identifiers and expects a not-found or forbidden result.
- Separate tests run raw SQL as the runtime role to confirm that RLS blocks cross-tenant rows.
- The suite runs in CI and blocks a merge into `main`. Every new endpoint must be added to the registry, and a test fails when one is missing.

### Tech_1.3.6 — Public and customer paths [Proposed]
- Public page reads resolve the handle to an organisation, then read through a dedicated public-reader module that returns explicit published-only data objects.
- Customer ordering resolves the organisation from the QR token, then runs under `forTenant`-style context with the organisation set from the verified token.

---

## Tech_1.4 — Permission catalog, sets and assignments

### Tech_1.4.1 — Catalog in code
- A typed `PERMISSIONS` constant lists each permission with its id, area, label, description, `sensitive` flag, `adminOnly` flag and optional limit schema (for example a maximum discount percentage).
- Permission sets store permission ids. Unknown ids are ignored on read and logged.

### Tech_1.4.2 — Tables
- `permission_sets` (`organization_id`, name, description, limits JSON).
- `permission_set_items` (`permission_set_id`, `permission`).
- `staff_assignments` (`organization_id`, `user_id`, `permission_set_id`, `all_branches`) with join tables `staff_assignment_branches` and `staff_assignment_stations`.

### Tech_1.4.3 — Evaluation
- `can(ctx, permission, resource?)`: Admins pass every permission within their organisation; Staff pass when an assignment that covers the resource's branch (and station, where relevant) contains the permission. Limits from the set are returned with the answer.
- Results may be memoised for a single request only. Never cache across requests.

### Tech_1.4.4 — Starter templates
- Templates (Branch Manager, Cashier, Waiter, Kitchen / Station, Inventory Manager) are defined in code and copied into rows when an organisation is created. They are not live references, so a later catalog change never alters an organisation's sets silently.
- New permissions introduced by later releases are off by default and shown to Admins as "new permissions available".

### Tech_1.4.5 — Guardrails
- Enforced in the service layer inside transactions: the last active Admin cannot be removed, demoted or deactivated (checked with a row lock); nobody edits their own set or assignment; a set in use cannot be deleted; every id in a request is checked to belong to the caller's organisation.

### Tech_1.4.6 — Home screen
- `homeRouteFor(ctx)` picks the landing route from the permissions the user holds (station queue, billing, orders inbox, dashboard).

---

## Tech_1.5 — Staff invitations and management

### Tech_1.5.1 — Invitations
- `invitations` (`organization_id`, email, token hash, `permission_set_id`, branch scope, station scope, `expires_at`, `used_at`, `invited_by`). Expiry 72 hours, single use. Accepting an invitation creates the user if needed and the assignment in one transaction.

### Tech_1.5.2 — Deactivation
- Setting a membership to `inactive` takes effect on the very next request because permissions are checked on every request. If the user has no other active membership, their sessions are deleted.

### Tech_1.5.3 — Invitation email
- A Resend template with the restaurant name, the inviter and an expiry notice.

---

## Tech_1.6 — Platform Super Admin and audited access

### Tech_1.6.1 — Separate login
- `platform_admins` table and a separate sign-in at `/platform/login`. Two-factor authentication (TOTP) is mandatory. The route is not linked from the public site.

### Tech_1.6.2 — Support access grants
- Reading a tenant's private data requires a `support_access_grants` row: admin, organisation, written reason, expiry (at most one hour), read-only scope. Every use is audited and the organisation's Owner is notified by email.

### Tech_1.6.3 — Data path [Proposed]
- Platform console queries run through explicit service functions on a separate `kaleva_platform` database role. Each function takes the organisation as a parameter, checks for a live grant and writes an audit row. There is no general-purpose bypass.

---

## Tech_1.7 — Audit logging

### Tech_1.7.1 — Schema
- `audit_logs`: id, `occurred_at`, `organization_id` (nullable), `branch_id`, `actor_type` (staff, platform, customer, system), `actor_id`, `action` (dot-separated, for example `permission_set.updated`), `entity_type`, `entity_id`, `before` and `after` JSON (redacted), `reason`, `request_id`, IP, user agent.

### Tech_1.7.2 — Append-only
- The runtime role has `INSERT` and `SELECT` only on the table. `UPDATE` and `DELETE` are revoked. Partition by month when volume requires it.

### Tech_1.7.3 — Helper and catalogue
- `audit(tx, entry)` runs inside the same transaction as the action. A catalogue file lists every audited action so that tests can check coverage for sensitive operations.

---

## Tech_1.8 — Rate limiting and security baseline

### Tech_1.8.1 — Rate limiting
- Upstash Ratelimit with sliding windows, keyed by IP and by account or table. Applied to sign-in, password reset, invitation acceptance, handle availability checks, public ordering and every sensitive action.

### Tech_1.8.2 — Security headers
- Content-Security-Policy with nonces, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` and `Permissions-Policy` that blocks the camera everywhere except the scan page.

### Tech_1.8.3 — Input and output
- Zod validation at every boundary. User-supplied text is rendered as plain text. `dangerouslySetInnerHTML` is not used for user content.

### Tech_1.8.4 — Bot protection [Proposed]
- A challenge service (Cloudflare Turnstile or Vercel BotID) can be switched on for sign-up and for public forms when abuse appears.

---

## Built notes (as implemented)

Where the build differs from the text above or adds detail. Decisions and reasons are in [../braindump.md](../braindump.md), "Autonomous decisions" A13 to A25.

- **Layout:** modules `identity`, `tenancy`, `access`, `audit`, `platform` and `onboarding` under `src/modules`. Each exposes its API through `index.ts`. A schema file may import another module's schema for foreign keys, and the platform module reads tenant tables through the platform role by design. Everything else goes through the owning module's index (lint-enforced).
- **Scoped data layer:** `withScope` in `src/lib/db/scope.ts` sets `app.org_id`, `app.branch_ids`, `app.user_id`, `app.system` and `app.invite_token_hash` inside the transaction. `forTenant(ctx, fn)` in the access module builds the scope from the tenant context. Public readers open read-only transactions (`forPublicReader`).
- **Roles:** `kaleva_owner` (migrations), `kaleva_app` (runtime), `kaleva_platform` (NOLOGIN, reached with `SET LOCAL ROLE`). Grants are re-applied after every migration (`grantStatements`). Platform-only tables are invisible to `kaleva_app`.
- **Isolation suite:** `tests/isolation`. `registry.ts` lists every registered operation with its negative test or its reason for none. `registry.test.ts` fails when an operation is missing or stale. Thin Server Actions point at the service that covers them (`coveredBy`).
- **Sessions:** cookie prefix `kaleva` (`__Secure-` over https), 12-hour refresh, 90-day ceiling in Better Auth, and our own limits on top: 7 days idle and 30 days absolute for ordinary staff, 30 and 90 days for station-only people (`sessionLimits`). The `__Host-` prefix is not used because Better Auth builds the cookie name from its prefix.
- **Verification links** are signed tokens; **reset tokens** are rows with hashed identifiers (A13).
- **CSP, headers and the camera policy:** `src/lib/security/headers.ts` and `src/proxy.ts` (A14).
- **Rate limits:** `src/lib/ratelimit.ts` holds every rule in one table (`RULES`).
