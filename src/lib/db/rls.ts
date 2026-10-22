import { sql } from "drizzle-orm";
import { pgPolicy, pgRole, type PgPolicy } from "drizzle-orm/pg-core";

/**
 * Row-level security helpers (Tech_1.3.3, Tech_1.3.4). The scoped data layer sets
 * `app.org_id`, `app.branch_ids` and `app.user_id` inside each transaction and the policies
 * read them. When a setting is missing the comparison is NULL and no row is visible:
 * fail closed. The runtime role is not the table owner and has no BYPASSRLS, so these
 * policies always apply to it.
 */
export const kalevaApp = pgRole("kaleva_app").existing();
export const kalevaPlatform = pgRole("kaleva_platform").existing();

/** The organisation the transaction is scoped to, or NULL. */
export const currentOrg = sql`nullif(current_setting('app.org_id', true), '')::uuid`;

/** The signed-in person, or NULL. */
export const currentUser = sql`nullif(current_setting('app.user_id', true), '')::uuid`;

/** True only inside `forSystem`, used by background jobs that sweep across organisations. */
export const isSystem = sql`current_setting('app.system', true) = 'on'`;

/**
 * The outlet rule as plain SQL text: the organisation matches and the outlet is in scope. `app.branch_ids`
 * is `*` for every outlet or a comma list. Kept as text so the isolation suite can create a probe table
 * with exactly the same expression (tests/isolation/branch-scope.test.ts).
 */
export const BRANCH_POLICY_EXPRESSION =
  "organization_id = nullif(current_setting('app.org_id', true), '')::uuid and " +
  // CASE guarantees the uuid cast is never attempted when the setting is the wildcard.
  "(case when current_setting('app.branch_ids', true) = '*' then true " +
  "else branch_id = any(string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]) end)";

/** Policies for a table that has `organization_id`. */
export function tenantPolicies(table: string): PgPolicy[] {
  const using = sql`organization_id = ${currentOrg}`;
  return [pgPolicy(`${table}_tenant`, { for: "all", to: kalevaApp, using, withCheck: using })];
}

/** Policies for a table that also has `branch_id`: the organisation matches and the outlet is in scope. */
export function branchPolicies(table: string): PgPolicy[] {
  const using = sql.raw(BRANCH_POLICY_EXPRESSION);
  return [pgPolicy(`${table}_branch`, { for: "all", to: kalevaApp, using, withCheck: using })];
}

/** Read-only access for background jobs running under `forSystem`. Add only to tables a job must sweep. */
export function systemPolicies(table: string): PgPolicy[] {
  return [
    pgPolicy(`${table}_system`, {
      for: "all",
      to: kalevaApp,
      using: isSystem,
      withCheck: isSystem,
    }),
  ];
}

/**
 * Read-only access for the platform role, scoped to one organisation by a verified support
 * access grant (Tech_1.6.3). The role has SELECT only; the organisation is set by the platform
 * service after it has checked for a live grant.
 */
export function platformReadPolicies(table: string): PgPolicy[] {
  return [
    pgPolicy(`${table}_platform_read`, {
      for: "select",
      to: kalevaPlatform,
      using: sql`organization_id = ${currentOrg}`,
    }),
  ];
}
