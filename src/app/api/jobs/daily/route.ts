import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { executeDueDeletions, runDunning } from "@/modules/subscriptions";

/**
 * The daily subscription run: dunning (Tech_8.3.3) and removal of restaurants whose deletion
 * grace period has ended (Tech_8.6.3). Vercel Cron calls this with the CRON_SECRET.
 */
registerOperation({ name: "route:jobs.daily", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  const dunning = await runDunning();
  const deletions = await executeDueDeletions();
  logger.info("daily subscription run finished", { ...dunning, ...deletions });
  return Response.json({ dunning, deletions }, { headers: { "Cache-Control": "no-store" } });
}
