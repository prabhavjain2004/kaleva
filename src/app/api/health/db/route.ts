import { sql } from "drizzle-orm";
import { withTransaction } from "@/lib/db";
import { logger } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";

/** Readiness: the database answers a trivial query as the runtime role (Tech_0.5.5). */
export async function GET() {
  const started = Date.now();
  try {
    await withTransaction((tx) => tx.execute(sql`select 1`));
    return Response.json(
      { status: "ok", latencyMs: Date.now() - started },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    logger.error("database health check failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return Response.json(
      { status: "unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
