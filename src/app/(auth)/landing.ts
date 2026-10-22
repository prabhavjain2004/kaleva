import { cookies } from "next/headers";
import { resolveLanding } from "@/modules/access";
import { getStaffSessionFromHeaders } from "@/modules/identity";

/**
 * Right after sign-in the new session cookie has been set in this same request, so it is read back from
 * the cookie jar (a request header does not have it yet). Returns where the person should land.
 */
export async function landingForCurrentCookies(): Promise<string> {
  const jar = await cookies();
  const session = await getStaffSessionFromHeaders(new Headers({ cookie: jar.toString() }));
  return session ? resolveLanding(session) : "/app";
}
