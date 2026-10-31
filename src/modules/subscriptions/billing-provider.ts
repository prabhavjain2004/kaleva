import { createHmac, timingSafeEqual } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { devUiEnabled } from "@/lib/flags";
import { webhookEvents } from "./schema";

/**
 * The subscription payment provider behind an interface (Tech_8.3.1). Razorpay is the candidate but its one-time UPI and
 * UPI AutoPay fit is not confirmed yet (braindump Q8), so the product speaks to one normalised event shape and a provider
 * adapter maps its own payloads onto it. Until an adapter and its secret exist, only the generic provider below is
 * available. It accepts nothing that is not signed with the shared webhook secret, and it can only complete a payment in
 * the sandbox (`devUiEnabled`), so it can never move money for real.
 *
 * Every payment and mandate carries Kaleva's own id as the provider's reference, so a webhook names the record it is about.
 * Money is never believed from a browser redirect: only an authenticated webhook can mark a payment as paid.
 */
export type NormalisedBillingEvent =
  | {
      id: string;
      type: "payment.succeeded";
      organizationId: string;
      /** Kaleva's id for the payment (the reference given to the provider). */
      paymentId: string;
      providerPaymentId: string;
      amountPaise: number;
    }
  | {
      id: string;
      type: "payment.failed";
      organizationId: string;
      paymentId: string;
      reason: string | null;
    }
  | {
      id: string;
      type: "payment.refunded";
      organizationId: string;
      paymentId: string;
      providerRefundId: string;
      amountPaise: number;
    }
  | {
      id: string;
      type: "mandate.authorised";
      organizationId: string;
      mandateId: string;
      providerMandateId: string;
    }
  | {
      id: string;
      type: "mandate.cancelled";
      organizationId: string;
      mandateId: string;
      reason: string | null;
    }
  | {
      id: string;
      type: "mandate.charge_failed";
      organizationId: string;
      mandateId: string;
      paymentId: string | null;
      reason: string | null;
    };

export interface PaymentOrderInput {
  /** Kaleva's payment id. Sent to the provider as the reference. */
  paymentId: string;
  organizationId: string;
  amountPaise: number;
  description: string;
  customerEmail: string | null;
}

export interface MandateInput {
  /** Kaleva's mandate id. Sent to the provider as the reference. */
  mandateId: string;
  organizationId: string;
  maxAmountPaise: number;
  customerEmail: string | null;
}

export interface BillingProvider {
  readonly name: string;
  /** Whether a checkout can be completed right now. False means the screens say online payment is not available yet. */
  checkoutAvailable(): boolean;
  createPaymentOrder(input: PaymentOrderInput): Promise<{ providerOrderId: string; checkoutUrl: string }>;
  createMandate(input: MandateInput): Promise<{ providerMandateId: string; authorisationUrl: string }>;
  cancelMandate(providerMandateId: string): Promise<void>;
  /** Asks the provider to collect `amountPaise` against an authorised mandate. The result arrives as a webhook. */
  chargeMandate(input: { providerMandateId: string; paymentId: string; amountPaise: number }): Promise<void>;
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

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const reasonOf = (v: unknown): string | null => (typeof v === "string" ? v.slice(0, 300) : null);

/**
 * The generic provider: accepts the normalised JSON shape signed with the shared secret. It is what tests, the sandbox and a
 * not-yet-chosen provider use. It has no shortcut signature: an unsigned or wrongly signed request is always refused.
 */
export class GenericBillingProvider implements BillingProvider {
  readonly name = "generic";

  checkoutAvailable(): boolean {
    return devUiEnabled(process.env) && Boolean(serverEnv().BILLING_WEBHOOK_SECRET);
  }

  async createPaymentOrder(input: PaymentOrderInput): Promise<{ providerOrderId: string; checkoutUrl: string }> {
    return {
      providerOrderId: `order_generic_${input.paymentId}`,
      checkoutUrl: `/app/settings/subscription/sandbox/payment/${input.paymentId}`,
    };
  }

  async createMandate(input: MandateInput): Promise<{ providerMandateId: string; authorisationUrl: string }> {
    return {
      providerMandateId: `mandate_generic_${input.mandateId}`,
      authorisationUrl: `/app/settings/subscription/sandbox/mandate/${input.mandateId}`,
    };
  }

  async cancelMandate(): Promise<void> {
    // Nothing to cancel at the provider: the generic provider holds no mandate.
  }

  async chargeMandate(): Promise<void> {
    // The generic provider collects nothing by itself. In the sandbox the result is sent as a signed webhook.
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
    const id = str(body.id);
    const organizationId = str(body.organizationId);
    if (!id || !organizationId) return null;

    switch (body.type) {
      case "payment.succeeded": {
        const amount = body.amountPaise;
        const paymentId = str(body.paymentId);
        const providerPaymentId = str(body.providerPaymentId);
        if (!paymentId || !providerPaymentId || typeof amount !== "number" || !Number.isInteger(amount) || amount < 0) {
          return null;
        }
        return { id, type: "payment.succeeded", organizationId, paymentId, providerPaymentId, amountPaise: amount };
      }
      case "payment.failed": {
        const paymentId = str(body.paymentId);
        if (!paymentId) return null;
        return { id, type: "payment.failed", organizationId, paymentId, reason: reasonOf(body.reason) };
      }
      case "payment.refunded": {
        const amount = body.amountPaise;
        const paymentId = str(body.paymentId);
        const providerRefundId = str(body.providerRefundId);
        if (!paymentId || !providerRefundId || typeof amount !== "number" || !Number.isInteger(amount) || amount <= 0) {
          return null;
        }
        return { id, type: "payment.refunded", organizationId, paymentId, providerRefundId, amountPaise: amount };
      }
      case "mandate.authorised": {
        const mandateId = str(body.mandateId);
        const providerMandateId = str(body.providerMandateId);
        if (!mandateId || !providerMandateId) return null;
        return { id, type: "mandate.authorised", organizationId, mandateId, providerMandateId };
      }
      case "mandate.cancelled": {
        const mandateId = str(body.mandateId);
        if (!mandateId) return null;
        return { id, type: "mandate.cancelled", organizationId, mandateId, reason: reasonOf(body.reason) };
      }
      case "mandate.charge_failed": {
        const mandateId = str(body.mandateId);
        if (!mandateId) return null;
        return {
          id,
          type: "mandate.charge_failed",
          organizationId,
          mandateId,
          paymentId: str(body.paymentId),
          reason: reasonOf(body.reason),
        };
      }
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
