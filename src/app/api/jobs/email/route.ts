import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { registerAllOutboxConsumers } from "@/modules/jobs";
import { processEmailJobs } from "@/modules/mail";

/**
 * Sends queued email (Tech_7.6.1). Dispatches pending outbox events first, so an event that just
 * happened is mailed in the same run, then sends due jobs with retries and backoff.
 */
registerOperation({ name: "route:jobs.email", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  registerAllOutboxConsumers();
  const dispatched = await dispatchPendingOutboxEvents(100);
  const result = await processEmailJobs({ limit: 50 });
  logger.info("email job run finished", { dispatched, ...result });
  return Response.json({ dispatched, ...result }, { headers: { "Cache-Control": "no-store" } });
}
