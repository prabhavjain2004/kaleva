import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { webhookEvents } from "./schema";

/**
 * The subscription billing provider behind an interface (Tech_8.3.1). Razorpay Subscriptions is
 * the candidate but its recurring and UPI AutoPay fit is not confirmed yet (braindump Q8), so the
 * product speaks to one normalised event shape and a provider adapter maps its own payloads onto
 * it. Until an adapter and its secret exist, only the generic provider below is available and it
 * accepts nothing that is not signed with the shared webhook secret.
 */
export type NormalisedBillingEvent =
  | {
      id: string;
      type: "subscription.charged";
      organizationId: string;
      providerSubscriptionId: string | null;
      providerPaymentId: string;
      /** Total taken from the card or UPI mandate, tax included. */
      amountPaise: number;
      periodStart: string;
      periodEnd: string;
    }
  | {
      id: string;
      type: "subscription.payment_failed";
      organizationId: string;
      providerSubscriptionId: string | null;
      reason: string | null;
    }
  | {
      id: string;
      type: "subscription.cancelled";
      organizationId: string;
      providerSubscriptionId: string | null;
    };

export interface CreateSubscriptionInput {
  organizationId: string;
  planSlug: string;
  billingCycle: "monthly" | "annual";
  customerEmail: string;
}

export interface BillingProvider {
  readonly name: string;
  createSubscription(input: CreateSubscriptionInput): Promise<{ providerSubscriptionId: string }>;
  cancelSubscription(providerSubscriptionId: string): Promise<void>;
  /** True only when `signature` is the provider's signature of `rawBody` under `secret`. */
  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean;
  /** Maps the provider's payload to a normalised event, or null for events we ignore. */
  parseWebhook(rawBody: string): NormalisedBillingEvent | null;
}

/** HMAC SHA-256 of the raw body, compared in constant time (Tech_8.3.2). */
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

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * The generic provider: accepts the normalised JSON shape signed with the shared secret. It is
 * what tests and a not-yet-chosen provider use. It has no shortcut signature: an unsigned or
 * wrongly signed request is always refused.
 */
export class GenericBillingProvider implements BillingProvider {
  readonly name = "generic";

  async createSubscription(
    input: CreateSubscriptionInput,
  ): Promise<{ providerSubscriptionId: string }> {
    return { providerSubscriptionId: `sub_generic_${input.organizationId.slice(0, 8)}_${Date.now()}` };
  }

  async cancelSubscription(): Promise<void> {
    // Nothing to cancel at the provider: the generic provider holds no mandate.
  }

  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
    return verifyHmacSignature(rawBody, signature, secret);
  }

  parseWebhook(rawBody: string): NormalisedBillingEvent | null {
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }
    const id = typeof body.id === "string" ? body.id : null;
    const organizationId = typeof body.organizationId === "string" ? body.organizationId : null;
    const providerSubscriptionId =
      typeof body.providerSubscriptionId === "string" ? body.providerSubscriptionId : null;
    if (!id || !organizationId) return null;

    switch (body.type) {
      case "subscription.charged": {
        const amount = body.amountPaise;
        if (
          typeof body.providerPaymentId !== "string" ||
          typeof amount !== "number" ||
          !Number.isInteger(amount) ||
          amount <= 0 ||
          !isIsoDate(body.periodStart) ||
          !isIsoDate(body.periodEnd)
        ) {
          return null;
        }
        return {
          id,
          type: "subscription.charged",
          organizationId,
          providerSubscriptionId,
          providerPaymentId: body.providerPaymentId,
          amountPaise: amount,
          periodStart: body.periodStart,
          periodEnd: body.periodEnd,
        };
      }
      case "subscription.payment_failed":
        return {
          id,
          type: "subscription.payment_failed",
          organizationId,
          providerSubscriptionId,
          reason: typeof body.reason === "string" ? body.reason : null,
        };
      case "subscription.cancelled":
        return { id, type: "subscription.cancelled", organizationId, providerSubscriptionId };
      default:
        return null;
    }
  }
}

export function getBillingProvider(): BillingProvider {
  // One provider today. The setting exists so an adapter can be added without touching callers.
  void serverEnv().BILLING_PROVIDER;
  return new GenericBillingProvider();
}

export type RecordedWebhook = { id: string; status: "pending" | "processed" | "failed" };

/**
 * Records an incoming webhook once per provider and event id (Tech_8.3.2). Returns the stored row's
 * status, so the caller can skip an event that is already processed and retry one that failed.
 */
export async function recordWebhookEvent(
  tx: Tx,
  input: { provider: string; eventId: string; eventType: string; payload: string },
): Promise<RecordedWebhook & { isDuplicate: boolean }> {
  const inserted = await tx
    .insert(webhookEvents)
    .values({
      provider: input.provider,
      eventId: input.eventId,
      eventType: input.eventType,
      payload: input.payload,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning({ id: webhookEvents.id });
  if (inserted[0]) return { id: inserted[0].id, status: "pending", isDuplicate: false };

  const [existing] = await tx
    .select({ id: webhookEvents.id, status: webhookEvents.status })
    .from(webhookEvents)
    .where(and(eq(webhookEvents.provider, input.provider), eq(webhookEvents.eventId, input.eventId)))
    .limit(1);
  if (!existing) throw new Error("Webhook event vanished after a conflict");
  return {
    id: existing.id,
    status: existing.status as RecordedWebhook["status"],
    isDuplicate: true,
  };
}

export async function markWebhookProcessed(tx: Tx, rowId: string, error?: string): Promise<void> {
  await tx
    .update(webhookEvents)
    .set({
      status: error ? "failed" : "processed",
      processedAt: new Date(),
      error: error ?? null,
      updatedAt: new Date(),
    })
    .where(eq(webhookEvents.id, rowId));
}
