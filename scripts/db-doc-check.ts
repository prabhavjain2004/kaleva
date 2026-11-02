/**
 * Checks docs/schema.md against the schema the committed migrations build (issue #88). It applies every migration to a
 * throwaway kt_ schema, reads the tables and columns back, and compares them with the doc: every table needs a section, every
 * column a row, and the type, required flag and primary key must match. It never touches the main schema, and it drops only
 * the schema it created. Exits with 1 and lists the differences when the doc is out of step.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createSchema, dropSchema, migrateSchema, readMigrations } from "../src/lib/db/admin";
import { dbUrls, poolFor } from "./env";

type LiveColumn = { table: string; column: string; type: string; notNull: boolean };
type DocColumn = { table: string; columns: string[]; type: string; required: string; key: string };

const TEST_PREFIX = "kt_doc_";

async function readLive(schema: string): Promise<{ columns: LiveColumn[]; primaryKeys: Map<string, Set<string>>; foreignKeys: number }> {
  const owner = poolFor(dbUrls().owner);
  owner.on("error", () => undefined);
  try {
    const cols = await owner.query<{ t: string; col: string; type: string; notnull: boolean }>(
      `select c.relname as t, a.attname as col, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull as notnull
         from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = $1 and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
        order by c.relname, a.attnum`,
      [schema],
    );
    const pks = await owner.query<{ t: string; def: string }>(
      `select c.relname as t, pg_get_constraintdef(k.oid) as def
         from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = $1 and k.contype = 'p'`,
      [schema],
    );
    const fks = await owner.query<{ n: number }>(
      `select count(*)::int as n from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = $1 and k.contype = 'f'`,
      [schema],
    );
    const primaryKeys = new Map<string, Set<string>>();
    for (const r of pks.rows) {
      const inside = /\((.*)\)/.exec(r.def)?.[1] ?? "";
      primaryKeys.set(r.t, new Set(inside.split(",").map((s) => s.trim().replaceAll('"', ""))));
    }
    return {
      columns: cols.rows.map((r) => ({ table: r.t, column: r.col, type: r.type, notNull: r.notnull })),
      primaryKeys,
      foreignKeys: fks.rows[0]?.n ?? 0,
    };
  } finally {
    await owner.end().catch(() => undefined);
  }
}

function readDoc(path: string): { rows: DocColumn[]; tables: string[]; header: string } {
  const text = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
  const rows: DocColumn[] = [];
  const tables: string[] = [];
  let current: string | null = null;
  for (const line of text.split("\n")) {
    const heading = /^### (\S+)\s*$/.exec(line);
    if (heading) {
      current = heading[1]!;
      tables.push(current);
      continue;
    }
    if (/^## /.test(line)) {
      current = null;
      continue;
    }
    if (!current || !line.startsWith("|")) continue;
    const cells = line.split("|").slice(1, -1).map((s) => s.trim());
    if (cells.length < 5 || !cells[0]!.startsWith("`")) continue;
    const columns = [...cells[0]!.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
    rows.push({ table: current, columns, type: cells[1]!, required: cells[2]!, key: cells[3]! });
  }
  return { rows, tables, header: text.split("\n").find((l) => l.startsWith("- **Size:**")) ?? "" };
}

const normalType = (t: string) =>
  t
    .replace(" (paise)", "")
    .replace("timestamp with time zone", "timestamptz")
    .replace(/^_(.*)\[\]$/, "$1[]")
    .replace(/^_(\w+)$/, "$1[]")
    .replace("int2[]", "smallint[]");

async function main(): Promise<void> {
  const urls = dbUrls();
  if (!urls.admin) throw new Error("NEON_DB is required.");
  const schema = `${TEST_PREFIX}${randomBytes(4).toString("hex")}`;
  const admin = poolFor(urls.admin);
  admin.on("error", () => undefined);
  await createSchema(admin, schema);
  await admin.end().catch(() => undefined);
  let live;
  try {
    const owner = poolFor(urls.owner);
    owner.on("error", () => undefined);
    await migrateSchema(owner, schema, readMigrations());
    await owner.end().catch(() => undefined);
    live = await readLive(schema);
  } finally {
    const cleaner = poolFor(urls.admin);
    cleaner.on("error", () => undefined);
    if (schema.startsWith(TEST_PREFIX)) await dropSchema(cleaner, schema).catch(() => undefined);
    await cleaner.end().catch(() => undefined);
  }

  const doc = readDoc("docs/schema.md");
  const problems: string[] = [];
  const liveTables = [...new Set(live.columns.map((c) => c.table))];
  for (const t of liveTables) if (!doc.tables.includes(t)) problems.push(`table ${t}: missing from schema.md`);
  for (const t of doc.tables) if (!liveTables.includes(t)) problems.push(`table ${t}: in schema.md but not in the migrations`);

  const documented = new Map<string, DocColumn>();
  for (const r of doc.rows) for (const c of r.columns) documented.set(`${r.table}.${c}`, r);
  for (const c of live.columns) {
    const row = documented.get(`${c.table}.${c.column}`);
    if (!row) {
      problems.push(`column ${c.table}.${c.column}: missing from schema.md`);
      continue;
    }
    if ((row.required === "Yes") !== c.notNull) problems.push(`column ${c.table}.${c.column}: required is "${row.required}" in schema.md but ${c.notNull ? "Yes" : "No"} in the migrations`);
    const isKey = live.primaryKeys.get(c.table)?.has(c.column) ?? false;
    if (/\bPK\b/.test(row.key) !== isKey) problems.push(`column ${c.table}.${c.column}: primary key is ${isKey ? "set" : "not set"} in the migrations`);
    if (normalType(row.type) !== normalType(c.type)) problems.push(`column ${c.table}.${c.column}: type is "${row.type}" in schema.md but "${c.type}" in the migrations`);
  }
  const liveColumns = new Set(live.columns.map((c) => `${c.table}.${c.column}`));
  for (const key of documented.keys()) if (!liveColumns.has(key)) problems.push(`column ${key}: in schema.md but not in the migrations`);

  const expected = `${liveTables.length} tables, ${live.columns.length} columns, ${live.foreignKeys} foreign-key constraints`;
  if (!doc.header.includes(expected)) problems.push(`header: the Size line should say "${expected}"`);

  if (problems.length > 0) {
    console.error(`docs/schema.md is out of step with the migrations (${problems.length} problem${problems.length === 1 ? "" : "s"}):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
    return;
  }
  console.log(`docs/schema.md matches the migrations: ${expected}.`);
}

void main();
