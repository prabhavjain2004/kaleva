import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env";
import { registerOperation } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { cleanupUnusedAssets } from "@/modules/media";

/**
 * Daily cleanup of pictures nothing uses (Tech_3.3.3). Vercel Cron calls this with the CRON_SECRET as a bearer
 * token. It takes no input and touches every restaurant through the system scope, so it is not tenant scoped.
 */
registerOperation({ name: "route:jobs.mediaCleanup", kind: "route", tenantScoped: false });

function authorised(request: Request): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request): Promise<Response> {
  if (!authorised(request)) return new Response("Unauthorized", { status: 401 });
  const result = await cleanupUnusedAssets();
  logger.info("media cleanup finished", result);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
