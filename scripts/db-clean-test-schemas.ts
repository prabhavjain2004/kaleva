/**
 * Removes leftover test schemas from crashed runs. Only schemas whose name starts with the
 * test prefix and whose embedded timestamp is older than 2 hours are dropped. Nothing else.
 */
import { dropSchema } from "../src/lib/db/admin";
import { toDirectHost } from "../src/lib/db/urls";
import { poolFor } from "./env";

const base = process.env.NEON_DB;
if (!base) throw new Error("NEON_DB is not set");
const admin = poolFor(toDirectHost(base), 1);
try {
  const rows = await admin.query<{ nspname: string }>(
    "select nspname from pg_namespace where nspname ~ '^kt_[0-9a-z]+_[0-9a-f]{8}$'",
  );
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  let dropped = 0;
  for (const { nspname } of rows.rows) {
    const stamp = parseInt(nspname.split("_")[1] ?? "", 36);
    if (Number.isFinite(stamp) && stamp < cutoff) {
      await dropSchema(admin, nspname);
      dropped++;
    }
  }
  console.log(`dropped ${dropped} stale test schema(s), kept ${rows.rowCount! - dropped}`);
} finally {
  await admin.end();
}
