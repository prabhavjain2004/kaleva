import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { alertStaleSessions } from "@/modules/orders";

/**
 * Raises alerts for tables that have been open a long time (Tech_4.6.4). Vercel Cron calls this with the CRON_SECRET as a
 * bearer token. It takes no input and never closes a session.
 */
registerOperation({ name: "route:jobs.staleSessions", kind: "route", tenantScoped: false });

function authorised(request: Request): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(request.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request): Promise<Response> {
  if (!authorised(request)) return new Response("Unauthorized", { status: 401 });
  const result = await alertStaleSessions();
  logger.info("stale session check finished", result);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
