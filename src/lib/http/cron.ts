import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "../env";

/** Job routes are called by Vercel Cron with `Authorization: Bearer <CRON_SECRET>`. Without a secret nothing is allowed. */
export function authorisedCron(request: Request): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const a = Buffer.from(request.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
