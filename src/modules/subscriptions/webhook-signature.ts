import { createHmac, timingSafeEqual } from "node:crypto";

/** HMAC SHA-256 of the raw body, compared in constant time (Tech_8.3.2). Razorpay signs its webhooks the same way. */
export function verifyHmacSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signWebhookBody(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}
