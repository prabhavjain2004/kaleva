import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { runExportJobs } from "@/modules/exports";
import { registerReportExportBuilder } from "@/modules/reports";
import { registerTenantDataExportBuilder } from "@/modules/subscriptions";

/** Builds queued exports and clears expired ones (Tech_7.4.2, Tech_8.6.2). Vercel Cron calls this. */
registerOperation({ name: "route:jobs.exports", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  registerReportExportBuilder();
  registerTenantDataExportBuilder();
  const result = await runExportJobs();
  logger.info("export job run finished", result);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
