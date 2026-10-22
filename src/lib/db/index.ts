import { sql } from "drizzle-orm";
import { serverEnv } from "../env";
import { createDb, type DbHandle, type Tx } from "./client";
import { retryIfNeverStarted } from "./retry";
import { deriveDbUrls } from "./urls";

export type { Db, DbHandle, Tx } from "./client";
export { createDb } from "./client";
export { kalevaApp, tenantPolicies, branchPolicies, currentOrg } from "./rls";
export { id, timestamps, createdAtOnly, organizationId, branchId, paise, bps } from "./columns";

const globalForDb = globalThis as unknown as {
  __kalevaDb?: DbHandle;
  __kalevaOverride?: DbHandle | undefined;
};

/** Tests point the whole data layer at their own per-run schema. Pass undefined to restore. */
export function overrideDbHandle(handle: DbHandle | undefined): void {
  globalForDb.__kalevaOverride = handle;
}

/** The shared runtime handle (kaleva_app over the pooled connection). One per server process. */
export function getDbHandle(): DbHandle {
  if (globalForDb.__kalevaOverride) return globalForDb.__kalevaOverride;
  if (!globalForDb.__kalevaDb) {
    const env = serverEnv();
    const urls = deriveDbUrls(env);
    globalForDb.__kalevaDb = createDb({ url: urls.app, schema: env.DB_SCHEMA, max: 8 });
  }
  return globalForDb.__kalevaDb;
}

/**
 * Runs `fn` in a transaction on the runtime role with the search path pinned for the
 * transaction (a pooled connection cannot rely on session state). Prefer the scoped
 * helpers in the tenancy module for tenant data; this is the bare building block.
 */
export async function withTransaction<T>(
  fn: (tx: Tx) => Promise<T>,
  handle: DbHandle = getDbHandle(),
): Promise<T> {
  return retryIfNeverStarted((markStarted) =>
    handle.db.transaction(async (tx) => {
      markStarted();
      await tx.execute(
        sql`select set_config('search_path', ${`"${handle.schema}", pg_catalog`}, true)`,
      );
      return fn(tx);
    }),
  );
}
