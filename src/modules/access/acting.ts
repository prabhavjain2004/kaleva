import { serverEnv } from "@/lib/env";
import { signValue, verifyValue } from "@/lib/signed";

/**
 * Taking over a shared device (PRD section 2.1 C). A restaurant signs one device in with an ordinary staff account. A waiter
 * then taps their name and types their PIN, and from that moment the app acts as that waiter: their permissions, their name
 * on every order and in the audit log. The claim is a signed cookie tied to the device's own session and restaurant, so
 * it cannot be moved to another device or kept after the device signs out, and it only ever names a staff member, never an Admin.
 */
export const ACTING_COOKIE = "kaleva.acting";

/** A shift: after this the device falls back to the account it was signed in with. */
export const ACTING_TTL_MS = 10 * 60 * 60 * 1000;

const PURPOSE = "acting-staff";

type ActingClaim = { s: string; o: string; u: string };

function key(): string {
  return serverEnv().DATA_ENCRYPTION_KEY as string;
}

export function issueActingToken(claim: { sessionId: string; organizationId: string; userId: string }): string {
  return signValue({ s: claim.sessionId, o: claim.organizationId, u: claim.userId }, key(), PURPOSE, ACTING_TTL_MS);
}

/** The person the device is acting as, only if the token is genuine, unexpired and made for this very session and restaurant. */
export function readActingToken(
  token: string | undefined,
  expected: { sessionId: string; organizationId: string },
  now: number = Date.now(),
): { userId: string } | null {
  const claim = verifyValue<ActingClaim>(token, key(), PURPOSE, now);
  if (!claim) return null;
  if (claim.s !== expected.sessionId || claim.o !== expected.organizationId) return null;
  return typeof claim.u === "string" ? { userId: claim.u } : null;
}

export function actingCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: Math.floor(ACTING_TTL_MS / 1000),
  };
}
