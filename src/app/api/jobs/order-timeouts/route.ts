import { authorisedCron } from "@/lib/http/cron";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { declineExpiredOrders } from "@/modules/orders";

/**
 * Declines orders nobody confirmed in time, with a message the guest sees (issue #57). Vercel Cron or any scheduler calls
 * this with the CRON_SECRET as a bearer token. It takes no input and only touches orders still waiting for confirmation.
 */
registerOperation({ name: "route:jobs.orderTimeouts", kind: "route", tenantScoped: false });

export async function GET(request: Request): Promise<Response> {
  if (!authorisedCron(request)) return new Response("Unauthorized", { status: 401 });
  const result = await declineExpiredOrders();
  logger.info("order timeout check finished", result);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
