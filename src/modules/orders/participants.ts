import { createHmac, randomBytes } from "node:crypto";
import { decrypt, encrypt, hashToken, lookupHash } from "@/lib/crypto";
import { serverEnv } from "@/lib/env";

/**
 * Participant tokens and phone protection (Tech_4.5.4, Tech_4.5.5). The token is 256 bits in an httpOnly cookie and only its
 * hash is stored. The phone is encrypted at rest (AES-256-GCM) and matched through a keyed hash, so it is never held or logged
 * in clear.
 */
export const PARTICIPANT_COOKIE = "kaleva_guest";
export const PARTICIPANT_TTL_SECONDS = 24 * 60 * 60;

function key(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) {
    throw new Error("DATA_ENCRYPTION_KEY is missing or too short. Run `pnpm secrets:generate`.");
  }
  return value;
}

export function newParticipantToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * The token for a participant created by a first order is derived from the order's idempotency key, so a retried first
 * order (a flaky connection) is given the same token again without ever storing the token itself.
 */
export function participantTokenFor(idempotencyKey: string, tableId: string): string {
  return createHmac("sha256", key())
    .update(`kaleva:participant:${tableId}:${idempotencyKey}`)
    .digest("base64url");
}

export const participantTokenHash = (token: string): string => hashToken(token);

export const encryptPhone = (e164: string): string => encrypt(e164, key(), "phone");
export const decryptPhone = (payload: string): string => decrypt(payload, key(), "phone");
export const phoneLookupHash = (e164: string): string => lookupHash(e164, key(), "phone");

export function isParticipantToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}
