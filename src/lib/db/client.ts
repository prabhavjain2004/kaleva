import { Pool, neonConfig, type PoolClient } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import ws from "ws";
import { DEFAULT_SCHEMA, assertSafeIdentifier } from "./urls";

/**
 * The only place that creates a database client (Tech_0.3.1, lint-enforced). Uses the
 * neon-serverless Pool because orders, billing and row-level security need interactive
 * transactions, which the HTTP driver cannot run.
 */
neonConfig.webSocketConstructor = ws;

export type Db = NeonDatabase<Record<string, never>>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type DbHandle = {
  db: Db;
  pool: Pool;
  schema: string;
  close: () => Promise<void>;
};

export type CreateDbOptions = {
  url: string;
  schema?: string;
  max?: number;
};

export function createDb({ url, schema = DEFAULT_SCHEMA, max = 5 }: CreateDbOptions): DbHandle {
  assertSafeIdentifier(schema);
  // Idle connections are dropped early: the server closes quiet connections, and a dead one in the pool
  // would fail the next transaction. See retryIfNeverStarted in retry.ts for the safety net.
  const pool = new Pool({ connectionString: url, max, idleTimeoutMillis: 5_000 });
  // The role default search_path covers the pooled app connection. This covers direct
  // connections (tests, scripts) where a per-run schema is used.
  pool.on("connect", (client: PoolClient) => {
    // A connection that the server closes must never crash the process.
    client.on("error", () => undefined);
    client.query(`set search_path to "${schema}", pg_catalog`).catch(() => undefined);
  });
  pool.on("error", () => undefined);
  const db = drizzle(pool) as unknown as Db;
  return { db, pool, schema, close: () => pool.end() };
}
