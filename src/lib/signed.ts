import { createHmac } from "node:crypto";
import { safeEqual } from "./crypto";

/**
 * Small signed values for cookies that carry no secret, only a claim that the server made earlier (Tech_4.4.2).
 * `<base64url(json)>.<base64url(hmac)>`. The signature covers the purpose, so a value made for one cookie cannot be
 * replayed as another. The payload always carries an expiry.
 */
export function signValue(
  payload: Record<string, unknown>,
  secret: string,
  purpose: string,
  ttlMs: number,
): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString(
    "base64url",
  );
  return `${body}.${mac(body, secret, purpose)}`;
}

export function verifyValue<T extends Record<string, unknown>>(
  value: string | undefined | null,
  secret: string,
  purpose: string,
  now: number = Date.now(),
): (T & { exp: number }) | null {
  if (!value || value.length > 2000) return null;
  const [body, signature, extra] = value.split(".");
  if (!body || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, mac(body, secret, purpose))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & {
      exp?: unknown;
    };
    if (typeof parsed.exp !== "number" || parsed.exp <= now) return null;
    return parsed as T & { exp: number };
  } catch {
    return null;
  }
}

function mac(body: string, secret: string, purpose: string): string {
  return createHmac("sha256", secret)
    .update(`kaleva:signed:${purpose}:`)
    .update(body)
    .digest("base64url");
}
