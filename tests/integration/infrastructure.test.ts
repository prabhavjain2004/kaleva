import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql, eq } from "drizzle-orm";
import { z } from "zod";
import { createTestDb, type TestDb } from "../support/test-db";
import { withIdempotency } from "../../src/lib/idempotency";
import { emitEvent, outboxEvents } from "../../src/lib/outbox";
import { createPipeline } from "../../src/lib/http/pipeline";
import { uuidv7 } from "../../src/lib/id";
import { withScope } from "../../src/lib/db/scope";
import { AppError } from "../../src/lib/errors";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t?.drop();
});

describe("test schema", () => {
  it("runs as a role that cannot bypass row-level security and owns nothing", async () => {
    const r = await t.app.db.execute(
      sql`select current_user as u, (select rolbypassrls or rolsuper from pg_roles where rolname = current_user) as bypass, current_schema() as s`,
    );
    const row = r.rows[0] as { u: string; bypass: boolean; s: string };
    expect(row.u).toBe("kaleva_app");
    expect(row.bypass).toBe(false);
    expect(row.s).toBe(t.schema);
    const owned = await t.app.db.execute(
      sql`select count(*)::int as n from pg_tables where schemaname = ${t.schema} and tableowner = current_user`,
    );
    expect((owned.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("withIdempotency", () => {
  it("runs the handler once for repeated and concurrent requests", async () => {
    let runs = 0;
    const call = (key: string, request: unknown) =>
      t.app.db.transaction((tx) =>
        withIdempotency(tx, { scope: "test:one", key, request }, async () => {
          runs++;
          await new Promise((r) => setTimeout(r, 150));
          return { order: 42 };
        }),
      );
    const results = await Promise.all([1, 2, 3, 4].map(() => call("key-aaaaaaaa", { a: 1, b: 2 })));
    expect(runs).toBe(1);
    expect(results.filter((r) => r.replayed)).toHaveLength(3);
    expect(results.every((r) => r.value.order === 42)).toBe(true);
    const again = await call("key-aaaaaaaa", { b: 2, a: 1 });
    expect(again.replayed).toBe(true);
    expect(runs).toBe(1);
  });

  it("rejects the same key with a different request", async () => {
    const call = (request: unknown) =>
      t.app.db.transaction((tx) =>
        withIdempotency(tx, { scope: "test:two", key: "key-bbbbbbbb", request }, async () => "ok"),
      );
    await call({ x: 1 });
    await expect(call({ x: 2 })).rejects.toMatchObject({ code: "idempotency_mismatch" });
  });

  it("does not remember a failed attempt, so it can be retried", async () => {
    const attempt = (fail: boolean) =>
      t.app.db.transaction((tx) =>
        withIdempotency(tx, { scope: "test:three", key: "key-cccccccc", request: {} }, async () => {
          if (fail) throw AppError.rule("Nope");
          return "done";
        }),
      );
    await expect(attempt(true)).rejects.toThrow("Nope");
    const ok = await attempt(false);
    expect(ok).toEqual({ value: "done", replayed: false });
  });
});

describe("outbox", () => {
  it("writes the event only when the transaction commits", async () => {
    const org = uuidv7();
    const handle = t.app;
    await expect(
      withScope(
        { orgId: org },
        async (tx) => {
          await emitEvent(tx, {
            organizationId: org,
            type: "x.rolled_back",
            aggregateType: "x",
            aggregateId: "1",
            payload: {},
          });
          throw new Error("boom");
        },
        handle,
      ),
    ).rejects.toThrow("boom");
    await withScope(
      { orgId: org },
      (tx) =>
        emitEvent(tx, {
          organizationId: org,
          type: "x.committed",
          aggregateType: "x",
          aggregateId: "2",
          payload: { n: 1 },
        }),
      handle,
    );
    const rows = await t.owner.db
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.organizationId, org));
    expect(rows.map((r) => r.type)).toEqual(["x.committed"]);
    expect(rows[0]?.dispatchedAt).toBeNull();
  });
});

describe("request pipeline", () => {
  type Actor = { userId: string };
  type Scope = { orgId: string };
  const pipeline = createPipeline<Actor, Scope>({
    authenticate: async ({ request }) => {
      const user = request?.headers.get("x-user");
      if (!user) throw AppError.unauthenticated();
      return { userId: user };
    },
    authorize: async (actor, input) => {
      const { orgId } = input as { orgId: string };
      if (actor.userId !== "owner-of-" + orgId) throw AppError.forbidden();
      return { orgId };
    },
    transact: (_scope, fn) => t.app.db.transaction(fn),
  });
  const echo = pipeline.route({
    name: "test.echo",
    input: z.object({ orgId: z.string(), n: z.number().int() }),
    handler: async ({ input, actor, tx }) => {
      const r = await tx.execute(sql`select 1 as one`);
      return { n: input.n * 2, by: actor.userId, one: (r.rows[0] as { one: number }).one };
    },
  });
  const post = (body: unknown, user?: string) =>
    echo(
      new Request("http://localhost/api/test", {
        method: "POST",
        body: JSON.stringify(body),
        headers: user ? { "x-user": user } : {},
      }),
    );

  it("runs authenticate, validate, authorise and the handler", async () => {
    const res = await post({ orgId: "a", n: 4 }, "owner-of-a");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ n: 8, by: "owner-of-a", one: 1 });
  });
  it("fails closed in order: 401, then 400, then 403", async () => {
    expect((await post({ orgId: "a", n: 4 })).status).toBe(401);
    const bad = await post({ orgId: "a", n: "x" }, "owner-of-a");
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.fields.n).toBeDefined();
    expect((await post({ orgId: "b", n: 1 }, "owner-of-a")).status).toBe(403);
  });
  it("turns unknown errors into a generic 500", async () => {
    const boom = pipeline.route({
      name: "test.boom",
      input: z.object({ orgId: z.string() }),
      handler: async () => {
        throw new Error("secret detail");
      },
    });
    const res = await boom(
      new Request("http://localhost/api/boom", {
        method: "POST",
        body: JSON.stringify({ orgId: "a" }),
        headers: { "x-user": "owner-of-a" },
      }),
    );
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret detail");
  });
});
