# ADR 0001: Tenancy and permissions use custom tables, not Better Auth's organisation plugin

Date: 2026-10-22 · Status: accepted · Refs: `Tech_1.1.6`, `Tech_1.2`, `Tech_1.4`

## Context

Better Auth is used for core staff identity: email and password, sessions in the database, email verification and password reset. It also ships an organisation plugin with members, roles and invitations. `Tech_1.1.6` asked to re-check the plugin when Phase 1 starts.

## Decision

Keep the organisation plugin **off**. Organisations, outlets (branches), memberships, permission sets, staff assignments and invitations are Kaleva's own tables.

## Reasons

- Access in Kaleva is a **permission set** assigned per person with an **outlet scope** and an optional **counter (station) scope**, and one person may hold different sets at different outlets. The plugin's model is one role per member per organisation, with no outlet or station dimension.
- Row-level security needs `organization_id` on every tenant table and the active organisation set by the scoped data layer. The plugin stores the active organisation on its own session record and leaves enforcement to the application. Our enforcement is two-layered (application plus PostgreSQL) and cannot hang off the plugin's tables.
- Guardrails (last Admin, no self-escalation, a set in use cannot be deleted, Owner rules, invitation scope) are domain rules that belong in our services inside transactions, with audit rows written in the same transaction.
- The plugin's invitation flow cannot carry a permission set, outlet scope and counter scope, nor the email wording and expiry that `UX_1.5` specifies.

## Consequences

- We maintain the membership and invitation tables ourselves. The cost is small and the schema is fully under test (`tests/integration/access.test.ts`, `tests/integration/invitations.test.ts`, `tests/isolation`).
- The active organisation is stored in `session_organizations`, keyed by the Better Auth session id, and re-validated against an active membership on every request.
- Better Auth's tables are `users`, `sessions`, `accounts` and `verifications`, created with UUIDv7 ids and snake_case columns (see `src/modules/identity/schema.ts`).
- Email verification links are signed tokens issued by Better Auth. Password reset tokens are single-use rows whose identifiers are stored hashed.
