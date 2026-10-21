/**
 * Applies committed migrations to the main application schema over the direct
 * connection as kaleva_owner (Tech_0.3.2). Additive only; a migration that was
 * changed after being applied is refused.
 */
import { migrateSchema, readMigrations } from "../src/lib/db/admin";
import { DEFAULT_SCHEMA } from "../src/lib/db/urls";
import { dbUrls, poolFor } from "./env";

const urls = dbUrls();
const schema = process.env.DB_SCHEMA ?? DEFAULT_SCHEMA;
const owner = poolFor(urls.owner);
try {
  const result = await migrateSchema(owner, schema, readMigrations());
  console.log(
    `schema ${schema}: applied ${result.applied.length}, already applied ${result.skipped.length}`,
  );
  for (const tag of result.applied) console.log(`  + ${tag}`);
} finally {
  await owner.end();
}
