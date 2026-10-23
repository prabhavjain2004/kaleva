import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { registerAllOutboxConsumers } from "@/modules/jobs";

/**
 * Sweeps unprocessed outbox events and pushes them to realtime channels (Tech_5.5.2).
 * Authenticated via CRON_SECRET as a bearer token.
 */
registerOperation({ name: "route:jobs.outboxSweeper", kind: "route", tenantScoped: false });

function authorised(request: Request): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(request.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request): Promise<Response> {
  if (!authorised(request)) return new Response("Unauthorized", { status: 401 });
  registerAllOutboxConsumers();
  const dispatched = await dispatchPendingOutboxEvents(100);
  logger.info("outbox sweeper finished", { dispatched });
  return Response.json({ dispatched }, { headers: { "Cache-Control": "no-store" } });
}
