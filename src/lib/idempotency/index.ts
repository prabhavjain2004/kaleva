import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors";
import type { Tx } from "../db/client";
import { idempotencyRecords } from "./schema";

/** Deterministic JSON: object keys are sorted so the same request always hashes the same. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

export function hashRequest(request: unknown): string {
  return createHash("sha256").update(stableStringify(request)).digest("hex");
}

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export type IdempotentResult<T> = { value: T; replayed: boolean };

export const idempotencyKeyPattern = /^[A-Za-z0-9_\-:.]{8,120}$/;

export function assertIdempotencyKey(key: string | null | undefined): string {
  if (!key || !idempotencyKeyPattern.test(key)) {
    throw AppError.validation("A valid idempotency key is required for this request.");
  }
  return key;
}

/**
 * Runs `handler` at most once for a (scope, key) pair (Tech_0.7.3). Must be called inside the
 * caller's transaction: the record, the work and the stored response commit together, and a
 * concurrent request with the same key waits on the unique index and then replays the stored
 * response. The same key with a different request body is rejected. A handler that throws
 * rolls everything back, so a failed attempt can be retried with the same key.
 */
export async function withIdempotency<T>(
  tx: Tx,
  input: { scope: string; key: string; request: unknown; ttlMs?: number },
  handler: () => Promise<T>,
): Promise<IdempotentResult<T>> {
  const requestHash = hashRequest(input.request);
  const inserted = await tx
    .insert(idempotencyRecords)
    .values({
      scope: input.scope,
      key: input.key,
      requestHash,
      expiresAt: new Date(Date.now() + (input.ttlMs ?? IDEMPOTENCY_TTL_MS)),
    })
    .onConflictDoNothing({ target: [idempotencyRecords.scope, idempotencyRecords.key] })
    .returning({ id: idempotencyRecords.id });

  const created = inserted[0];
  if (created) {
    const value = await handler();
    await tx
      .update(idempotencyRecords)
      .set({ responseStatus: 200, response: value as never })
      .where(eq(idempotencyRecords.id, created.id));
    return { value, replayed: false };
  }

  const [existing] = await tx
    .select()
    .from(idempotencyRecords)
    .where(and(eq(idempotencyRecords.scope, input.scope), eq(idempotencyRecords.key, input.key)))
    .limit(1);
  if (!existing) throw AppError.conflict("This request is already being processed. Try again.");
  if (existing.requestHash !== requestHash) {
    throw new AppError(
      "idempotency_mismatch",
      "This request key was already used for a different request.",
    );
  }
  if (existing.response === null) {
    throw AppError.conflict("This request is already being processed. Try again.");
  }
  return { value: existing.response as T, replayed: true };
}
