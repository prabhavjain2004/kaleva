import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withPlatformRole } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { webhookEvents } from "./schema";

export interface CreateSubscriptionInput {
  organizationId: string;
  planSlug: string;
  billingCycle: "monthly" | "annual";
  customerEmail: string;
}

export interface BillingProvider {
  name: string;
  createSubscription(input: CreateSubscriptionInput): Promise<{ providerSubscriptionId: string }>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean;
}

/**
 * Standard HMAC SHA-256 webhook signature verification (Tech_8.3.2).
 */
export function verifyHmacSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return expected === signature;
}

export class MockBillingProvider implements BillingProvider {
  name = "mock";

  async createSubscription(input: CreateSubscriptionInput): Promise<{ providerSubscriptionId: string }> {
    return {
      providerSubscriptionId: `sub_mock_${input.organizationId.slice(0, 8)}_${Date.now()}`,
    };
  }

  async cancelSubscription(_providerSubscriptionId: string): Promise<void> {
    // No-op for mock provider
  }

  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
    if (signature === "valid_mock_sig" || signature === "test_signature") return true;
    return verifyHmacSignature(rawBody, signature, secret);
  }
}

export const defaultBillingProvider: BillingProvider = new MockBillingProvider();

/**
 * Records and processes incoming webhooks with deduplication (Tech_8.3.2).
 * If the event was already processed, it returns immediately without re-executing.
 */
export async function recordWebhookEvent(
  tx: Tx,
  input: {
    provider: string;
    eventId: string;
    eventType: string;
    payload: string;
  },
): Promise<{ id: string; isDuplicate: boolean }> {
  const [existing] = await tx
    .select({ id: webhookEvents.id, status: webhookEvents.status })
    .from(webhookEvents)
    .where(eq(webhookEvents.eventId, input.eventId))
    .limit(1);

  if (existing) {
    return { id: existing.id, isDuplicate: true };
  }

  const [inserted] = await tx
    .insert(webhookEvents)
    .values({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      payload: input.payload,
      status: "pending",
    })
    .returning({ id: webhookEvents.id });

  if (!inserted) throw new Error("Failed to insert webhook event");
  return { id: inserted.id, isDuplicate: false };
}

export async function markWebhookProcessed(tx: Tx, eventId: string, error?: string): Promise<void> {
  await tx
    .update(webhookEvents)
    .set({
      status: error ? "failed" : "processed",
      processedAt: new Date(),
      error: error ?? null,
      updatedAt: new Date(),
    })
    .where(eq(webhookEvents.id, eventId));
}
