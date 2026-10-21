import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, PoolClient } from "@neondatabase/serverless";
import { APP_ROLE, OWNER_ROLE, quoteIdent, quoteLiteral } from "./urls";

/**
 * Database administration used by scripts and tests (roles, schemas, migrations,
 * grants). Everything here is idempotent and only ever touches the schema it is given.
 * Never call these from request handlers.
 */

/** Tables that are append-only: the runtime role may INSERT and SELECT but not UPDATE or DELETE (HLD_0.3.5, Tech_1.7.2). */
export const APPEND_ONLY_TABLES = [
  "audit_logs",
  "support_access_log",
  "bill_adjustments",
  "payments",
  "refunds",
  "bill_corrections",
  "order_status_history",
  "ticket_status_history",
  "menu_change_log",
  "usage_events",
] as const;

export async function ensureRoles(
  admin: Pool,
  passwords: { owner: string; app: string },
): Promise<void> {
  const roleSql = (role: string, password: string) => `
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = ${quoteLiteral(role)}) then
        create role ${quoteIdent(role)} login password ${quoteLiteral(password)}
          nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
      else
        alter role ${quoteIdent(role)} with login password ${quoteLiteral(password)}
          nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
      end if;
    end $$;`;
  await admin.query(roleSql(OWNER_ROLE, passwords.owner));
  await admin.query(roleSql(APP_ROLE, passwords.app));
  // The bootstrap role must be able to create schemas owned by kaleva_owner.
  try {
    await admin.query(
      `grant ${quoteIdent(OWNER_ROLE)} to current_user with set true, inherit true`,
    );
  } catch {
    // Already a member with the needed options on this server version.
  }
  await admin.query(
    `do $$ begin execute format('grant connect, temporary on database %I to ${OWNER_ROLE}, ${APP_ROLE}', current_database()); end $$;`,
  );
}

export async function createSchema(admin: Pool, schema: string): Promise<void> {
  await admin.query(
    `create schema if not exists ${quoteIdent(schema)} authorization ${quoteIdent(OWNER_ROLE)}`,
  );
}

/** Drops one schema created by this project. The caller is responsible for passing only its own schema. */
export async function dropSchema(admin: Pool, schema: string): Promise<void> {
  await admin.query(`drop schema if exists ${quoteIdent(schema)} cascade`);
}

export type Migration = { tag: string; sql: string; hash: string };

export function readMigrations(dir = join(process.cwd(), "drizzle")): Migration[] {
  const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map(({ tag }) => {
    const sql = readFileSync(join(dir, `${tag}.sql`), "utf8");
    return { tag, sql, hash: createHash("sha256").update(sql).digest("hex") };
  });
}

/** Grants the runtime role what it needs inside one schema and removes write access from append-only tables. */
export function grantStatements(schema: string): string {
  const s = quoteIdent(schema);
  const app = quoteIdent(APP_ROLE);
  const revokes = APPEND_ONLY_TABLES.map(
    (t) => `
    do $$ begin
      if to_regclass(${quoteLiteral(`${schema}.${t}`)}) is not null then
        execute 'revoke update, delete, truncate on ${s}.${quoteIdent(t)} from ${app}';
      end if;
    end $$;`,
  ).join("\n");
  return `
    grant usage on schema ${s} to ${app};
    grant select, insert, update, delete on all tables in schema ${s} to ${app};
    grant usage, select on all sequences in schema ${s} to ${app};
    ${revokes}`;
}

/**
 * Applies every migration into one schema in order, inside one transaction per
 * migration, and records them. Used for the main application schema.
 */
export async function migrateSchema(
  owner: Pool,
  schema: string,
  migrations: Migration[],
): Promise<{ applied: string[]; skipped: string[] }> {
  const client = await owner.connect();
  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    await client.query(`set search_path to ${quoteIdent(schema)}, pg_catalog`);
    await client.query(
      `create table if not exists ${quoteIdent(schema)}."__kaleva_migrations" (tag text primary key, hash text not null, applied_at timestamptz not null default now())`,
    );
    const done = await client.query<{ tag: string; hash: string }>(
      `select tag, hash from ${quoteIdent(schema)}."__kaleva_migrations"`,
    );
    const doneMap = new Map(done.rows.map((r) => [r.tag, r.hash]));
    for (const m of migrations) {
      const existing = doneMap.get(m.tag);
      if (existing) {
        if (existing !== m.hash) {
          throw new Error(
            `Migration ${m.tag} was changed after it was applied. Add a new migration instead.`,
          );
        }
        skipped.push(m.tag);
        continue;
      }
      await runInTransaction(client, async () => {
        await client.query(m.sql);
        await client.query(
          `insert into ${quoteIdent(schema)}."__kaleva_migrations" (tag, hash) values ($1, $2)`,
          [m.tag, m.hash],
        );
      });
      applied.push(m.tag);
    }
    await client.query(grantStatements(schema));
  } finally {
    client.release();
  }
  return { applied, skipped };
}

async function runInTransaction(client: PoolClient, fn: () => Promise<void>): Promise<void> {
  await client.query("begin");
  try {
    await fn();
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  }
}

/**
 * Fast path for tests: runs all migrations as one multi-statement query. Not tracked.
 * The schema must be freshly created.
 */
export async function applyMigrationsOnce(
  owner: Pool,
  schema: string,
  migrations: Migration[],
): Promise<void> {
  const client = await owner.connect();
  try {
    await client.query(`set search_path to ${quoteIdent(schema)}, pg_catalog`);
    await client.query(
      `begin;\n${migrations.map((m) => m.sql).join("\n;\n")}\n;\n${grantStatements(schema)}\ncommit;`,
    );
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
