import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { processWebhookDeliveries } from "@/modules/integrations";
import { registerAllOutboxConsumers } from "@/modules/jobs";

/** Sends queued outbound webhooks with retries and backoff (Tech_9.6.1). Vercel Cron calls this with the CRON_SECRET. */
registerOperation({ name: "route:jobs.webhooks", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  registerAllOutboxConsumers();
  await dispatchPendingOutboxEvents(100);
  const result = await processWebhookDeliveries({ limit: 50 });
  logger.info("webhook delivery run finished", result);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
