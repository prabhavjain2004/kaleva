import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, PoolClient } from "@neondatabase/serverless";
import { APP_ROLE, OWNER_ROLE, PLATFORM_ROLE, quoteIdent, quoteLiteral } from "./urls";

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
  "usage_events",
  "stock_movements",
  "loyalty_ledgers",
  "subscription_refunds",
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
        alter role ${quoteIdent(role)} with login password ${quoteLiteral(password)};
      end if;
    end $$;`;
  await admin.query(roleSql(OWNER_ROLE, passwords.owner));
  await admin.query(roleSql(APP_ROLE, passwords.app));
  // The platform role cannot log in. The runtime role may switch to it inside a transaction
  // (SET LOCAL ROLE) but does not inherit its privileges (Tech_1.6.3).
  await admin.query(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname = ${quoteLiteral(PLATFORM_ROLE)}) then
        create role ${quoteIdent(PLATFORM_ROLE)} nologin nosuperuser nocreatedb nocreaterole nobypassrls noreplication;
      end if;
    end $$;`);
  await admin.query(
    `grant ${quoteIdent(PLATFORM_ROLE)} to ${quoteIdent(APP_ROLE)} with inherit false, set true`,
  );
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

export type Migration = {
  tag: string;
  sql: string;
  /** SHA-256 of the file with LF line endings. This is what a new migration records. */
  hash: string;
  /** The same file with LF and with CRLF line endings. A migration applied from a Windows checkout was recorded with the CRLF one. */
  equivalentHashes: string[];
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function readMigrations(dir = join(process.cwd(), "drizzle")): Migration[] {
  const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as {
    entries: { tag: string }[];
  };
  return journal.entries.map(({ tag }) => {
    const raw = readFileSync(join(dir, `${tag}.sql`), "utf8");
    // drizzle-kit qualifies foreign key targets with "public". The application schema is named,
    // so references must resolve through the search_path instead. The hash covers the file as committed.
    const sql = raw.replaceAll('"public".', "");
    // Git may check the same file out with LF or CRLF line endings (core.autocrlf on Windows). The text is the same, so both
    // count as the file as committed. Anything else that differs is a real change and is refused.
    const lf = raw.replace(/\r\n/g, "\n");
    const hash = sha256(lf);
    return { tag, sql, hash, equivalentHashes: [hash, sha256(lf.replace(/\n/g, "\r\n"))] };
  });
}

/** Tables only the platform realm may touch: the runtime role has no privileges on them at all. */
export const PLATFORM_ONLY_TABLES = ["platform_admins", "platform_sessions"] as const;

/** Global identity and infrastructure tables the platform role must not read (it gets a few columns of users). */
export const PLATFORM_DENIED_TABLES = [
  "sessions",
  "accounts",
  "verifications",
  "customer_users",
  "customer_sessions",
  "customer_accounts",
  "customer_verifications",
  "idempotency_records",
] as const;

function ifTable(schema: string, table: string, statement: string): string {
  return `
    do $$ begin
      if to_regclass(${quoteLiteral(`${schema}.${table}`)}) is not null then
        execute ${quoteLiteral(statement)};
      end if;
    end $$;`;
}

/**
 * The restaurant's own role may edit the profile columns of its organisation row but not `status`, `id` or `created_at`.
 * Status (suspended, pending deletion, deleted) belongs to the platform role; the few restaurant flows that must change it
 * go through `setOrganizationStatus`. The column list is read from the catalogue, so a column added by a later migration is
 * editable once the grants run again, with no list to forget to update.
 */
function organizationColumnGrants(schema: string): string {
  const s = quoteIdent(schema);
  const app = quoteIdent(APP_ROLE);
  return `
    do $$ declare cols text; begin
      if to_regclass(${quoteLiteral(`${schema}.organizations`)}) is not null then
        execute ${quoteLiteral(`revoke update on ${s}.organizations from ${app}`)};
        select string_agg(quote_ident(column_name), ', ') into cols
          from information_schema.columns
          where table_schema = ${quoteLiteral(schema)} and table_name = 'organizations'
            and column_name not in ('id', 'status', 'created_at');
        execute ${quoteLiteral("grant update (")} || cols || ${quoteLiteral(`) on ${s}.organizations to ${app}`)};
      end if;
    end $$;`;
}

/**
 * Grants the runtime and platform roles what they need inside one schema, removes write access
 * from append-only tables, and keeps platform-only tables away from the runtime role.
 */
export function grantStatements(schema: string): string {
  const s = quoteIdent(schema);
  const app = quoteIdent(APP_ROLE);
  const platform = quoteIdent(PLATFORM_ROLE);
  const appRevokes = APPEND_ONLY_TABLES.map((t) =>
    ifTable(schema, t, `revoke update, delete, truncate on ${s}.${quoteIdent(t)} from ${app}`),
  );
  const appDenied = PLATFORM_ONLY_TABLES.map((t) =>
    ifTable(schema, t, `revoke all on ${s}.${quoteIdent(t)} from ${app}`),
  );
  const platformGrants = PLATFORM_ONLY_TABLES.map((t) =>
    ifTable(
      schema,
      t,
      `grant select, insert, update, delete on ${s}.${quoteIdent(t)} to ${platform}`,
    ),
  );
  const platformDenied = PLATFORM_DENIED_TABLES.map((t) =>
    ifTable(schema, t, `revoke all on ${s}.${quoteIdent(t)} from ${platform}`),
  );
  const lines = (xs: string[]) => xs.join("\n");
  return `
    grant usage on schema ${s} to ${app};
    grant select, insert, update, delete on all tables in schema ${s} to ${app};
    grant usage, select on all sequences in schema ${s} to ${app};
    ${lines(appRevokes)}
    ${lines(appDenied)}
    ${organizationColumnGrants(schema)}
    grant usage on schema ${s} to ${platform};
    grant select on all tables in schema ${s} to ${platform};
    ${lines(platformDenied)}
    ${lines(platformGrants)}
    ${ifTable(schema, "users", `revoke all on ${s}.users from ${platform}`)}
    ${ifTable(schema, "users", `grant select (id, name, email) on ${s}.users to ${platform}`)}
    ${ifTable(schema, "support_access_grants", `grant insert, update on ${s}.support_access_grants to ${platform}`)}
    ${ifTable(schema, "plans", `revoke insert, update, delete, truncate on ${s}.plans from ${app}`)}
    ${ifTable(schema, "plan_prices", `revoke insert, update, delete, truncate on ${s}.plan_prices from ${app}`)}
    ${ifTable(schema, "promo_codes", `revoke insert, update, delete, truncate on ${s}.promo_codes from ${app}`)}
    ${ifTable(schema, "plans", `grant insert, update, delete on ${s}.plans to ${platform}`)}
    ${ifTable(schema, "plan_prices", `grant insert, update, delete on ${s}.plan_prices to ${platform}`)}
    ${ifTable(schema, "promo_codes", `grant insert, update, delete on ${s}.promo_codes to ${platform}`)}
    ${ifTable(schema, "branch_entitlements", `grant insert, update, delete on ${s}.branch_entitlements to ${platform}`)}
    ${ifTable(schema, "subscription_payments", `grant insert, update on ${s}.subscription_payments to ${platform}`)}
    ${ifTable(schema, "subscription_refunds", `grant insert on ${s}.subscription_refunds to ${platform}`)}
    ${ifTable(schema, "promo_redemptions", `grant insert on ${s}.promo_redemptions to ${platform}`)}
    ${ifTable(schema, "feature_flags", `grant insert, update, delete on ${s}.feature_flags to ${platform}`)}
    ${ifTable(schema, "platform_settings", `revoke insert, update, delete, truncate on ${s}.platform_settings from ${app}`)}
    ${ifTable(schema, "platform_settings", `grant insert, update, delete on ${s}.platform_settings to ${platform}`)}
    ${ifTable(schema, "feature_flag_overrides", `grant insert, update, delete on ${s}.feature_flag_overrides to ${platform}`)}
    ${ifTable(schema, "subscriptions", `grant insert, update on ${s}.subscriptions to ${platform}`)}
    ${ifTable(schema, "entitlement_overrides", `grant insert, update, delete on ${s}.entitlement_overrides to ${platform}`)}
    ${ifTable(schema, "usage_records", `grant insert, update, delete on ${s}.usage_records to ${platform}`)}
    ${ifTable(schema, "tenant_deletions", `grant insert, update on ${s}.tenant_deletions to ${platform}`)}
    ${ifTable(schema, "organizations", `grant update (status, updated_at) on ${s}.organizations to ${platform}`)}
    ${ifTable(schema, "webhook_events", `grant insert, update on ${s}.webhook_events to ${platform}`)}
    ${ifTable(schema, "audit_logs", `revoke update, delete, truncate on ${s}.audit_logs from ${platform}`)}
    ${ifTable(schema, "audit_logs", `grant insert on ${s}.audit_logs to ${platform}`)}`;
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
        if (existing !== m.hash && !m.equivalentHashes.includes(existing)) {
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
