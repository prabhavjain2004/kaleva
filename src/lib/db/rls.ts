import { sql } from "drizzle-orm";
import { pgPolicy, pgRole, type PgPolicy } from "drizzle-orm/pg-core";

/**
 * Row-level security helpers (Tech_1.3.3, Tech_1.3.4). The scoped data layer sets
 * `app.org_id` and `app.branch_ids` inside each transaction. Policies read them.
 * When a setting is missing the comparison is NULL and no row is visible: fail closed.
 */
export const kalevaApp = pgRole("kaleva_app").existing();

/** The organisation the transaction is scoped to, or NULL. */
export const currentOrg = sql`nullif(current_setting('app.org_id', true), '')::uuid`;

/** True when the transaction may see every outlet of its organisation. */
const allBranches = sql`current_setting('app.branch_ids', true) = '*'`;

const branchList = sql`string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]`;

/** Policies for a table that has `organization_id`. */
export function tenantPolicies(table: string): PgPolicy[] {
  const using = sql`organization_id = ${currentOrg}`;
  return [pgPolicy(`${table}_tenant`, { for: "all", to: kalevaApp, using, withCheck: using })];
}

/** Policies for a table that also has `branch_id`: the organisation matches and the outlet is in scope. */
export function branchPolicies(table: string): PgPolicy[] {
  const using = sql`organization_id = ${currentOrg} and (${allBranches} or branch_id = any(${branchList}))`;
  return [pgPolicy(`${table}_branch`, { for: "all", to: kalevaApp, using, withCheck: using })];
}
