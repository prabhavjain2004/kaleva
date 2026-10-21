/**
 * Creates (or refreshes) the database roles and the main application schema.
 * Idempotent: safe to run any number of times. Uses the project role from NEON_DB
 * over the direct connection. Never prints connection strings or passwords.
 */
import { ensureRoles, createSchema } from "../src/lib/db/admin";
import { APP_ROLE, DEFAULT_SCHEMA, OWNER_ROLE, quoteIdent, toDirectHost } from "../src/lib/db/urls";
import { ensureLocalSecret, poolFor } from "./env";

const adminBase = process.env.NEON_DB;
if (!adminBase) throw new Error("NEON_DB is not set; cannot create roles.");

const owner = ensureLocalSecret("KALEVA_OWNER_PASSWORD");
const app = ensureLocalSecret("KALEVA_APP_PASSWORD");
const schema = process.env.DB_SCHEMA ?? DEFAULT_SCHEMA;

const admin = poolFor(toDirectHost(adminBase));
try {
  await ensureRoles(admin, { owner, app });
  console.log(`roles ready: ${OWNER_ROLE}, ${APP_ROLE}`);
  await createSchema(admin, schema);
  // The pooled runtime connection cannot rely on session SET, so the role carries the default.
  await admin.query(
    `alter role ${quoteIdent(APP_ROLE)} set search_path = ${quoteIdent(schema)}, pg_catalog`,
  );
  await admin.query(
    `alter role ${quoteIdent(OWNER_ROLE)} set search_path = ${quoteIdent(schema)}, pg_catalog`,
  );
  const check = await admin.query(
    "select rolname, rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = any($1)",
    [[OWNER_ROLE, APP_ROLE]],
  );
  for (const r of check.rows) {
    console.log(
      `${r.rolname}: superuser=${r.rolsuper} bypassrls=${r.rolbypassrls} createrole=${r.rolcreaterole}`,
    );
    if (r.rolbypassrls || r.rolsuper)
      throw new Error(`${r.rolname} must not bypass row-level security`);
  }
  console.log(`schema ready: ${schema}`);
} finally {
  await admin.end();
}
