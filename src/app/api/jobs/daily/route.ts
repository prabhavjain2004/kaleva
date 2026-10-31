import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { executeDueDeletions, runAutopayCollections, runBillingSweep } from "@/modules/subscriptions";

/**
 * The billing run: UPI AutoPay collections for restaurants with an approved mandate, then renewal reminders and warnings and the
 * one-row summary (Tech_8.3.3), then removal of restaurants whose deletion grace period has ended (Tech_8.6.3). Access itself
 * never waits for this job: it is worked out from the dates on every request. Safe to call as often as every hour, which suits
 * the 24-hour payment window better than once a day. Vercel Cron calls this with the CRON_SECRET.
 */
registerOperation({ name: "route:jobs.daily", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  const autopay = await runAutopayCollections();
  const sweep = await runBillingSweep();
  const deletions = await executeDueDeletions();
  logger.info("billing run finished", { ...autopay, ...sweep, ...deletions });
  return Response.json({ autopay, sweep, deletions }, { headers: { "Cache-Control": "no-store" } });
}
