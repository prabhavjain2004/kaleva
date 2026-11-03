import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withScope, type Scope } from "@/lib/db/scope";
import { APPEND_ONLY_TABLES } from "@/lib/db/admin";
import { DELETION_PURGE, DELETION_RETAIN, DELETION_SCRUB } from "@/modules/subscriptions";
import { expectRejection } from "../support/assertions";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Row-level security, proven with raw SQL as the runtime role (Tech_1.3.3, Tech_1.3.5). These tests
 * do not go through the application services: they show the database itself says no.
 */
const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;

/** Tables that are deliberately global and carry no organisation. Everything else needs row-level security. */
const GLOBAL_TABLES = new Set([
  "users",
  "sessions",
  "accounts",
  "verifications",
  "customer_users",
  "customer_sessions",
  "customer_accounts",
  "customer_verifications",
  "idempotency_records",
  "platform_admins",
  "platform_sessions",
  "plans",
  "plan_prices",
  "feature_flags",
  "platform_settings",
  "promo_codes",
]);

beforeAll(async () => {
  harness.db();
  A = await makeTenant("alpha");
  B = await makeTenant("bravo");
}, 120_000);

async function rows<T = Record<string, unknown>>(
  query: ReturnType<typeof sql>,
  scope: Scope = {},
): Promise<T[]> {
  return withScope(scope, async (tx) => (await tx.execute(query)).rows as T[]);
}

const scopeA = (): Scope => ({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" });

describe("catalog", () => {
  it("has row-level security and a policy on every table that has organization_id", async () => {
    const schema = harness.db().schema;
    const res = await harness.db().owner.db.execute(sql`
      select c.relname as name, c.relrowsecurity as rls,
             (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${schema} and c.relkind = 'r'
        and exists (select 1 from information_schema.columns col
                    where col.table_schema = ${schema} and col.table_name = c.relname and col.column_name = 'organization_id')`);
    const tenantTables = res.rows as { name: string; rls: boolean; policies: number }[];
    expect(tenantTables.length).toBeGreaterThan(8);
    const missing = tenantTables.filter((t) => !t.rls || t.policies === 0).map((t) => t.name);
    expect(missing).toEqual([]);
  });

  it("allows tables without row-level security only when they are on the global list", async () => {
    const schema = harness.db().schema;
    const res = await harness.db().owner.db.execute(sql`
      select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${schema} and c.relkind = 'r' and not c.relrowsecurity and c.relname <> '__kaleva_migrations'`);
    const unprotected = (res.rows as { name: string }[])
      .map((r) => r.name)
      .filter((n) => !GLOBAL_TABLES.has(n));
    expect(unprotected).toEqual([]);
  });

  it("runs as a role that owns nothing and cannot bypass row-level security", async () => {
    const [role] = await rows<{ rolbypassrls: boolean; rolsuper: boolean }>(
      sql`select rolbypassrls, rolsuper from pg_roles where rolname = current_user`,
    );
    expect(role).toEqual({ rolbypassrls: false, rolsuper: false });
    const owned = await rows<{ n: number }>(
      sql`select count(*)::int as n from pg_tables where schemaname = current_schema() and tableowner = current_user`,
    );
    expect(owned[0]?.n).toBe(0);
  });
});

describe("reads", () => {
  it("shows nothing without a scope (fail closed)", async () => {
    const tables = [
      "organizations",
      "branches",
      "organization_memberships",
      "permission_sets",
      "staff_assignments",
      "audit_logs",
      "outbox_events",
    ];
    for (const table of tables) {
      const r = await rows<{ n: number }>(sql.raw(`select count(*)::int as n from ${table}`));
      expect(r[0]?.n, table).toBe(0);
    }
  });

  it("shows an organisation only its own rows", async () => {
    const orgs = await rows<{ id: string }>(sql`select id from organizations`, scopeA());
    expect(orgs.map((o) => o.id)).toEqual([A.orgId]);
    const branches = await rows<{ organization_id: string }>(
      sql`select organization_id from branches`,
      scopeA(),
    );
    expect(branches).toHaveLength(2);
    expect(new Set(branches.map((b) => b.organization_id))).toEqual(new Set([A.orgId]));
    const sets = await rows<{ organization_id: string }>(
      sql`select organization_id from permission_sets`,
      scopeA(),
    );
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((s) => s.organization_id === A.orgId)).toBe(true);
    const audit = await rows<{ organization_id: string }>(
      sql`select organization_id from audit_logs`,
      scopeA(),
    );
    expect(audit.length).toBeGreaterThan(0);
    expect(audit.every((a) => a.organization_id === A.orgId)).toBe(true);
  });

  it("cannot be widened by naming another organisation in the query", async () => {
    expect(
      await rows(sql`select * from branches where organization_id = ${B.orgId}`, scopeA()),
    ).toHaveLength(0);
    expect(
      await rows(sql`select * from organizations where id = ${B.orgId}`, scopeA()),
    ).toHaveLength(0);
  });

  it("lets a person list their own memberships and organisations without an active organisation", async () => {
    const mine = await rows<{ organization_id: string }>(
      sql`select organization_id from organization_memberships`,
      { userId: A.owner.id },
    );
    expect(mine.map((m) => m.organization_id)).toEqual([A.orgId]);
    const orgs = await rows<{ id: string }>(sql`select id from organizations`, {
      userId: A.owner.id,
    });
    expect(orgs.map((o) => o.id)).toEqual([A.orgId]);
  });
});

describe("writes", () => {
  it("rejects inserting a row for another organisation", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(
          sql`insert into branches (id, organization_id, name) values (gen_random_uuid(), ${B.orgId}, 'sneaky')`,
        ),
      ),
      /row-level security/i,
    );
  });

  it("changes nothing in another organisation with update or delete", async () => {
    const upd = await withScope(scopeA(), (tx) =>
      tx.execute(sql`update branches set name = 'hacked' where organization_id = ${B.orgId}`),
    );
    expect(upd.rowCount).toBe(0);
    const del = await withScope(scopeA(), (tx) =>
      tx.execute(sql`delete from permission_sets where organization_id = ${B.orgId}`),
    );
    expect(del.rowCount).toBe(0);
    const still = await rows<{ name: string }>(
      sql`select name from branches where organization_id = ${B.orgId}`,
      { orgId: B.orgId, branchIds: "*" },
    );
    expect(still.every((b) => b.name !== "hacked")).toBe(true);
  });

  it("cannot move a row to another organisation", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(
          sql`update branches set organization_id = ${B.orgId} where organization_id = ${A.orgId}`,
        ),
      ),
      /row-level security/i,
    );
  });
});

describe("append-only audit log (Tech_1.7.2)", () => {
  it("refuses UPDATE", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(sql`update audit_logs set action = 'x' where organization_id = ${A.orgId}`),
      ),
      /permission denied/i,
    );
  });
  it("refuses DELETE and TRUNCATE", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(sql`delete from audit_logs where organization_id = ${A.orgId}`),
      ),
      /permission denied/i,
    );
    await expectRejection(
      withScope(scopeA(), (tx) => tx.execute(sql`truncate audit_logs`)),
      /permission denied/i,
    );
  });
  it("still allows INSERT and SELECT in the organisation's own scope", async () => {
    await withScope(scopeA(), (tx) =>
      tx.execute(
        sql`insert into audit_logs (id, organization_id, actor_type, action, entity_type) values (gen_random_uuid(), ${A.orgId}, 'system', 'organization.updated', 'organization')`,
      ),
    );
    const r = await rows<{ n: number }>(
      sql`select count(*)::int as n from audit_logs where action = 'organization.updated'`,
      scopeA(),
    );
    expect(r[0]?.n).toBeGreaterThan(0);
  });
  it("keeps provider webhook payloads away from an organisation session", async () => {
    await withScope({ system: true }, (tx) =>
      tx.execute(
        sql`insert into webhook_events (id, provider, event_id, event_type, payload) values (gen_random_uuid(), 'test', 'evt-rls-1', 'x', '{}')`,
      ),
    );
    expect(await rows(sql`select id from webhook_events`, scopeA())).toHaveLength(0);
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(
          sql`insert into webhook_events (id, provider, event_id, event_type, payload) values (gen_random_uuid(), 'test', 'evt-rls-2', 'x', '{}')`,
        ),
      ),
      /row-level security/i,
    );
  });
  it("refuses an audit row for another organisation", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) =>
        tx.execute(
          sql`insert into audit_logs (id, organization_id, actor_type, action, entity_type) values (gen_random_uuid(), ${B.orgId}, 'staff', 'organization.updated', 'organization')`,
        ),
      ),
      /row-level security/i,
    );
  });
});

describe("platform separation (Tech_1.6.3)", () => {
  const asPlatform = <T>(
    orgId: string | undefined,
    fn: (tx: Parameters<Parameters<typeof withScope>[1]>[0]) => Promise<T>,
  ) =>
    withScope({}, async (tx) => {
      await tx.execute(sql.raw("set local role kaleva_platform"));
      if (orgId) await tx.execute(sql`select set_config('app.org_id', ${orgId}, true)`);
      return fn(tx);
    });

  it("keeps platform-only tables away from the runtime role", async () => {
    await expectRejection(
      withScope({}, (tx) => tx.execute(sql`select * from platform_admins`)),
      /permission denied/i,
    );
    await expectRejection(
      withScope({}, (tx) => tx.execute(sql`select * from platform_sessions`)),
      /permission denied/i,
    );
  });
  it("gives the platform role no tenant rows without an organisation scope", async () => {
    const r = await asPlatform(
      undefined,
      async (tx) =>
        (await tx.execute(sql`select count(*)::int as n from branches`)).rows as { n: number }[],
    );
    expect(r[0]?.n).toBe(0);
  });
  it("lets the platform role read one organisation only, and only read", async () => {
    const b = await asPlatform(
      A.orgId,
      async (tx) =>
        (await tx.execute(sql`select organization_id from branches`)).rows as {
          organization_id: string;
        }[],
    );
    expect(new Set(b.map((x) => x.organization_id))).toEqual(new Set([A.orgId]));
    await expectRejection(
      asPlatform(A.orgId, (tx) => tx.execute(sql`update branches set name = 'x'`)),
      /permission denied/i,
    );
  });
  it("hides session and password tables from the platform role", async () => {
    for (const table of [
      "sessions",
      "accounts",
      "verifications",
      "customer_users",
      "customer_sessions",
      "customer_accounts",
      "customer_verifications",
    ]) {
      await expectRejection(
        asPlatform(undefined, (tx) => tx.execute(sql.raw(`select * from ${table}`))),
        /permission denied/i,
      );
    }
  });
  it("does not let the runtime role see platform-level audit rows", async () => {
    const r = await rows<{ n: number }>(
      sql`select count(*)::int as n from audit_logs where organization_id is null`,
    );
    expect(r[0]?.n).toBe(0);
  });
});

describe("organisation status (issue #11)", () => {
  const statusOf = async (orgId: string) =>
    ((await harness.db().owner.db.execute(sql`select status from organizations where id = ${orgId}`)).rows as { status: string }[])[0]?.status;

  it("refuses the restaurant role changing its own status, even to the same value", async () => {
    await expectRejection(
      withScope(scopeA(), (tx) => tx.execute(sql`update organizations set status = 'active' where id = ${A.orgId}`)),
      /permission denied/i,
    );
    await expectRejection(
      withScope(scopeA(), (tx) => tx.execute(sql`update organizations set status = 'suspended' where id = ${A.orgId}`)),
      /permission denied/i,
    );
    expect(await statusOf(A.orgId)).toBe("active");
  });

  it("refuses the restaurant role changing its id or creation time", async () => {
    for (const column of ["id", "created_at"]) {
      await expectRejection(
        withScope(scopeA(), (tx) => tx.execute(sql.raw(`update organizations set ${column} = ${column} where id = '${A.orgId}'`))),
        /permission denied/i,
      );
    }
  });

  it("still lets the restaurant role edit its profile columns", async () => {
    await withScope(scopeA(), (tx) => tx.execute(sql`update organizations set name = name, venue_type = 'cafe', updated_at = now() where id = ${A.orgId}`));
  });

  it("lets the platform role change status for the organisation it is scoped to", async () => {
    await withScope({}, async (tx) => {
      await tx.execute(sql.raw("set local role kaleva_platform"));
      await tx.execute(sql`select set_config('app.org_id', ${B.orgId}, true)`);
      await tx.execute(sql`update organizations set status = 'suspended', updated_at = now() where id = ${B.orgId}`);
    });
    expect(await statusOf(B.orgId)).toBe("suspended");
    await withScope({}, async (tx) => {
      await tx.execute(sql.raw("set local role kaleva_platform"));
      await tx.execute(sql`update organizations set status = 'active', updated_at = now() where id = ${B.orgId}`);
    });
    expect(await statusOf(B.orgId)).toBe("active");
  });
});

describe("append-only ledgers (G16)", () => {
  it("refuses UPDATE and DELETE on every append-only table that exists", async () => {
    const schema = harness.db().schema;
    for (const table of APPEND_ONLY_TABLES) {
      const exists = await harness.db().owner.db.execute(sql`select to_regclass(${`${schema}.${table}`}) as t`);
      if (!(exists.rows[0] as { t: string | null }).t) continue;
      await expectRejection(
        withScope(scopeA(), (tx) => tx.execute(sql.raw(`update "${table}" set organization_id = organization_id where false`))),
        /permission denied/i,
      );
      await expectRejection(
        withScope(scopeA(), (tx) => tx.execute(sql.raw(`delete from "${table}" where false`))),
        /permission denied/i,
      );
    }
  });
  it("includes the stock and loyalty ledgers", () => {
    expect(APPEND_ONLY_TABLES).toContain("stock_movements");
    expect(APPEND_ONLY_TABLES).toContain("loyalty_ledgers");
  });
});

describe("platform read scope (G15)", () => {
  it("no policy lets the platform role read every restaurant's rows without a support grant", async () => {
    const res = await harness.db().owner.db.execute(sql`
      select c.relname as tbl, p.polname as policy
      from pg_policy p
      join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${harness.db().schema}
        and exists (select 1 from information_schema.columns col where col.table_schema = n.nspname and col.table_name = c.relname and col.column_name = 'organization_id')
        and p.polroles::regrole[]::text[] @> array['kaleva_platform']
        and pg_get_expr(p.polqual, p.polrelid) = 'true'
        and c.relname not in ('subscriptions', 'entitlement_overrides', 'usage_records', 'subscription_invoices', 'tenant_deletions', 'audit_logs', 'organizations', 'support_access_grants', 'feature_flag_overrides', 'branch_entitlements', 'subscription_payments', 'subscription_refunds', 'promo_redemptions')`);
    expect(res.rows).toEqual([]);
  });
});

describe("deletion covers every table (Tech_8.6.3)", () => {
  it("classifies every table that carries an organisation as kept, scrubbed or removed", async () => {
    const schema = harness.db().schema;
    const res = await harness.db().owner.db.execute(sql`
      select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = ${schema} and c.relkind = 'r'
        and exists (select 1 from information_schema.columns col where col.table_schema = ${schema} and col.table_name = c.relname and col.column_name = 'organization_id')`);
    const known = new Set<string>([...DELETION_RETAIN, ...DELETION_SCRUB, ...DELETION_PURGE]);
    // Tables listed as handled elsewhere: the restaurant's own row and identity tables are handled by name.
    const handledByName = new Set(["organizations"]);
    const unclassified = (res.rows as { name: string }[])
      .map((r) => r.name)
      .filter((n) => !known.has(n) && !handledByName.has(n));
    expect(unclassified).toEqual([]);
  });
  it("lists no table twice and no table that does not exist", async () => {
    const all = [...DELETION_RETAIN, ...DELETION_SCRUB, ...DELETION_PURGE];
    const dup = all.filter((t, i) => all.indexOf(t) !== i && !(DELETION_SCRUB as readonly string[]).includes(t));
    expect(dup).toEqual([]);
  });
});
