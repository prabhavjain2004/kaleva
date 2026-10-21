import { config } from "dotenv";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";

config({ path: [".env.local", ".env"], quiet: true });
neonConfig.webSocketConstructor = ws;

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.NEON_DB?.replace("-pooler", "");
if (!url) throw new Error("No database variable found");
const pool = new Pool({ connectionString: url });
const r = await pool.query(
  "select current_user as u, version() as v, (select rolsuper or rolcreaterole from pg_roles where rolname = current_user) as can_create_roles, (select string_agg(nspname, ',') from pg_namespace where nspname not like 'pg_%' and nspname <> 'information_schema') as schemas",
);
const row = r.rows[0];
console.log("connected: ok");
console.log("server:", String(row.v).split(" ").slice(0, 2).join(" "));
console.log("can create roles:", row.can_create_roles);
console.log("schemas present:", row.schemas);
const t = await pool.query(
  "select count(*)::int as n from information_schema.tables where table_schema not in ('pg_catalog','information_schema')",
);
console.log("existing user tables:", t.rows[0].n);
await pool.end();
