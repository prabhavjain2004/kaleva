import { randomBytes } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import {
  applyMigrationsOnce,
  createSchema,
  dropSchema,
  readMigrations,
} from "../../src/lib/db/admin";
import { createDb, type DbHandle } from "../../src/lib/db/client";
import { deriveDbUrls } from "../../src/lib/db/urls";

neonConfig.webSocketConstructor = ws;

/** Every schema created by a test run starts with this prefix, and cleanup only ever drops names with it. */
export const TEST_SCHEMA_PREFIX = "kt_";

export type TestDb = {
  /** Unique schema created by this run. */
  schema: string;
  /** Runtime role (kaleva_app): row-level security applies. */
  app: DbHandle;
  /** Owner role (kaleva_owner): bypasses RLS as table owner. Only for arranging fixtures. */
  owner: DbHandle;
  drop: () => Promise<void>;
};

export function newTestSchemaName(): string {
  return `${TEST_SCHEMA_PREFIX}${Date.now().toString(36)}_${randomBytes(4).toString("hex")}`;
}

/**
 * Creates a uniquely named schema in the Neon database, applies every migration into it and
 * returns handles scoped to it. `drop()` removes only this schema. Nothing else is touched.
 */
export async function createTestDb(): Promise<TestDb> {
  const urls = deriveDbUrls(process.env);
  if (!urls.admin) throw new Error("NEON_DB is required to create test schemas.");
  const schema = newTestSchemaName();
  const admin = new Pool({ connectionString: urls.admin, max: 1 });
  const ownerPool = new Pool({ connectionString: urls.owner, max: 1 });
  let created = false;
  try {
    await createSchema(admin, schema);
    created = true;
    await applyMigrationsOnce(ownerPool, schema, readMigrations());
  } catch (error) {
    if (created) await dropSchema(admin, schema).catch(() => undefined);
    await admin.end();
    await ownerPool.end();
    throw error;
  } finally {
    await ownerPool.end().catch(() => undefined);
  }
  const app = createDb({ url: urls.appDirect, schema, max: 4 });
  const owner = createDb({ url: urls.owner, schema, max: 2 });
  return {
    schema,
    app,
    owner,
    drop: async () => {
      if (!schema.startsWith(TEST_SCHEMA_PREFIX))
        throw new Error("Refusing to drop a schema this run did not create");
      await app.close().catch(() => undefined);
      await owner.close().catch(() => undefined);
      try {
        await dropSchema(admin, schema);
      } finally {
        await admin.end().catch(() => undefined);
      }
    },
  };
}
