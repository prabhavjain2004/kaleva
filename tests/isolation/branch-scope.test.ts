import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { BRANCH_POLICY_EXPRESSION } from "@/lib/db/rls";
import { withScope, type Scope } from "@/lib/db/scope";
import { uuidv7 } from "@/lib/id";
import { expectRejection } from "../support/assertions";
import { withTestDatabase } from "../support/harness";

/**
 * Outlet-level row-level security (Tech_1.3.4). Phase 1 has no outlet-owned table yet, so this test builds a
 * probe table with exactly the policy expression that `branchPolicies()` generates and proves the rule:
 * an Admin sees every outlet of the organisation, staff see only their outlets, nobody sees another organisation.
 */
const harness = withTestDatabase();
const orgA = uuidv7();
const orgB = uuidv7();
const outlet1 = uuidv7();
const outlet2 = uuidv7();
const outletB = uuidv7();

beforeAll(async () => {
  const owner = harness.db().owner.db;
  await owner.execute(
    sql.raw(
      `create table branch_probe (id uuid primary key, organization_id uuid not null, branch_id uuid not null, note text)`,
    ),
  );
  await owner.execute(sql.raw(`alter table branch_probe enable row level security`));
  await owner.execute(
    sql.raw(
      `create policy branch_probe_branch on branch_probe for all to kaleva_app using (${BRANCH_POLICY_EXPRESSION}) with check (${BRANCH_POLICY_EXPRESSION})`,
    ),
  );
  await owner.execute(
    sql.raw(`grant select, insert, update, delete on branch_probe to kaleva_app`),
  );
  for (const [org, branch, note] of [
    [orgA, outlet1, "a1"],
    [orgA, outlet2, "a2"],
    [orgB, outletB, "b1"],
  ] as const) {
    await owner.execute(
      sql`insert into branch_probe (id, organization_id, branch_id, note) values (${uuidv7()}, ${org}, ${branch}, ${note})`,
    );
  }
}, 60_000);

const notes = (scope: Scope) =>
  withScope(scope, async (tx) =>
    (
      (await tx.execute(sql`select note from branch_probe order by note`)).rows as {
        note: string;
      }[]
    ).map((r) => r.note),
  );

describe("outlet scope", () => {
  it("shows every outlet of the organisation to someone with all outlets", async () => {
    expect(await notes({ orgId: orgA, branchIds: "*" })).toEqual(["a1", "a2"]);
  });
  it("shows only the chosen outlets to someone with a limited scope", async () => {
    expect(await notes({ orgId: orgA, branchIds: [outlet1] })).toEqual(["a1"]);
    expect(await notes({ orgId: orgA, branchIds: [outlet1, outlet2] })).toEqual(["a1", "a2"]);
  });
  it("never shows another organisation's outlet, even when it is named", async () => {
    expect(await notes({ orgId: orgA, branchIds: [outletB] })).toEqual([]);
    expect(await notes({ orgId: orgB, branchIds: [outlet1] })).toEqual([]);
  });
  it("fails closed with no scope, an empty scope or no organisation", async () => {
    expect(await notes({})).toEqual([]);
    expect(await notes({ orgId: orgA })).toEqual([]);
    expect(await notes({ orgId: orgA, branchIds: [] })).toEqual([]);
    expect(await notes({ branchIds: "*" })).toEqual([]);
  });
  it("refuses a write outside the outlet scope", async () => {
    await expectRejection(
      withScope({ orgId: orgA, branchIds: [outlet1] }, (tx) =>
        tx.execute(
          sql`insert into branch_probe (id, organization_id, branch_id, note) values (${uuidv7()}, ${orgA}, ${outlet2}, 'x')`,
        ),
      ),
      /row-level security/i,
    );
    const changed = await withScope({ orgId: orgA, branchIds: [outlet1] }, (tx) =>
      tx.execute(sql`update branch_probe set note = 'hacked' where branch_id = ${outlet2}`),
    );
    expect(changed.rowCount).toBe(0);
  });
});
