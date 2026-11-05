import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { devUiEnabled } from "@/lib/flags";
import { RazorpayBillingProvider } from "./razorpay-provider";
import { verifyHmacSignature } from "./webhook-signature";
import { webhookEvents } from "./schema";

/**
 * The subscription payment provider behind an interface (Tech_8.3.1). Razorpay is the candidate but its one-time UPI
 * fit is not confirmed yet (braindump Q8), so the product speaks to one normalised event shape and a provider
 * adapter maps its own payloads onto it. Until an adapter and its secret exist, only the generic provider below is
 * available. It accepts nothing that is not signed with the shared webhook secret, and it can only complete a payment in
 * the sandbox (`devUiEnabled`), so it can never move money for real.
 *
 * Every payment carries Kaleva's own id as the provider's reference, so a webhook names the record it is about.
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
      type: "autopay.status";
      organizationId: string;
      /** Kaleva's id for the autopay. */
      autopayId: string;
      status: AutopayEventStatus;
      nextChargeAt: Date | null;
    }
  | {
      id: string;
      type: "autopay.charged";
      organizationId: string;
      autopayId: string;
      providerPaymentId: string;
      amountPaise: number;
      nextChargeAt: Date | null;
    };

/** Where the provider says an autopay has got to. */
export type AutopayEventStatus = "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed";

/**
 * How a provider names the payment an event is about, when the event carries the provider's own ids and not Kaleva's. The
 * server looks the payment up by these ids, so an event can only ever touch a payment that this provider order was made for.
 */
export type ProviderRef = { orderId?: string; providerPaymentId?: string; providerSubscriptionId?: string };

/** An event whose restaurant and payment are not known yet: they are found from `ref` before the event is applied. */
export type UnresolvedBillingEvent =
  | { id: string; type: "payment.succeeded"; ref: ProviderRef; providerPaymentId: string; amountPaise: number }
  | { id: string; type: "payment.failed"; ref: ProviderRef; reason: string | null }
  | { id: string; type: "payment.refunded"; ref: ProviderRef; providerRefundId: string; amountPaise: number }
  | { id: string; type: "autopay.status"; ref: ProviderRef; status: AutopayEventStatus; nextChargeAt: Date | null }
  | { id: string; type: "autopay.charged"; ref: ProviderRef; providerPaymentId: string; amountPaise: number; nextChargeAt: Date | null };

export type ParsedBillingEvent = NormalisedBillingEvent | UnresolvedBillingEvent;

/** What the webhook route passes along besides the body: the provider's unique id for this delivery, if it sends one. */
export type WebhookMeta = { eventId: string | null };

export interface PaymentOrderInput {
  /** Kaleva's payment id. Sent to the provider as the reference. */
  paymentId: string;
  organizationId: string;
  amountPaise: number;
  description: string;
  customerEmail: string | null;
}

export interface AutopayInput {
  /** Kaleva's id for the autopay. Sent to the provider as the reference. */
  autopayId: string;
  organizationId: string;
  /** What one charge costs. */
  amountPaise: number;
  /** Days between charges. */
  periodDays: number;
  /** When the first charge should happen. Null means as soon as the owner has approved. */
  startAt: Date | null;
  description: string;
}

export interface BillingProvider {
  readonly name: string;
  /** Whether this provider can charge on a schedule. Only then does the pay screen offer autopay. */
  readonly supportsAutopay: boolean;
  /** Sets up a schedule of charges, to be approved by the owner in the provider's own window. */
  createAutopay?(input: AutopayInput): Promise<{ providerPlanId: string; providerSubscriptionId: string }>;
  /** Where the provider says a schedule has got to, read directly. Null when that means nothing yet (not approved, paused). */
  fetchAutopayStatus?(providerSubscriptionId: string): Promise<{ status: AutopayEventStatus; nextChargeAt: Date | null } | null>;
  /** Stops the schedule at once, so nothing more can be charged. Stopping one that has already stopped is not an error. */
  cancelAutopay?(providerSubscriptionId: string): Promise<void>;
  /** Hands money back for one payment. Refunding one that is already fully refunded is not an error (the id is then null). */
  refundPayment?(providerPaymentId: string, amountPaise: number, reference: string): Promise<{ providerRefundId: string | null }>;
  /** Whether a checkout can be completed right now. False means the screens say online payment is not available yet. */
  checkoutAvailable(): boolean;
  createPaymentOrder(input: PaymentOrderInput): Promise<{ providerOrderId: string; checkoutUrl: string }>;
  /** True only when `signature` is the provider's signature of `rawBody` under `secret`. */
  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean;
  /** Maps the provider's payload to a normalised event, or null for events we ignore. */
  parseWebhook(rawBody: string, meta: WebhookMeta): ParsedBillingEvent | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const reasonOf = (v: unknown): string | null => (typeof v === "string" ? v.slice(0, 300) : null);

/**
 * The generic provider: accepts the normalised JSON shape signed with the shared secret. It is what tests, the sandbox and a
 * not-yet-chosen provider use. It has no shortcut signature: an unsigned or wrongly signed request is always refused.
 */
export class GenericBillingProvider implements BillingProvider {
  readonly name = "generic";
  readonly supportsAutopay = false;

  checkoutAvailable(): boolean {
    return devUiEnabled(process.env) && Boolean(serverEnv().BILLING_WEBHOOK_SECRET);
  }

  async createPaymentOrder(input: PaymentOrderInput): Promise<{ providerOrderId: string; checkoutUrl: string }> {
    return {
      providerOrderId: `order_generic_${input.paymentId}`,
      checkoutUrl: `/app/settings/subscription/sandbox/payment/${input.paymentId}`,
    };
  }

  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
    return verifyHmacSignature(rawBody, signature, secret);
  }

  parseWebhook(rawBody: string, _meta?: WebhookMeta): NormalisedBillingEvent | null {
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
      default:
        return null;
    }
  }
}

export function getBillingProvider(): BillingProvider {
  const env = serverEnv();
  // Razorpay only when it is asked for by name. Nothing is guessed from the keys being present, so a developer machine with live
  // keys in its environment never moves real money by accident.
  if (env.BILLING_PROVIDER === "razorpay") {
    return new RazorpayBillingProvider({
      keyId: env.RAZORPAY_KEY_ID ?? null,
      keySecret: env.RAZORPAY_KEY_SECRET ?? null,
      webhookSecret: env.BILLING_WEBHOOK_SECRET ?? null,
    });
  }
  return new GenericBillingProvider();
}

export { signWebhookBody, verifyHmacSignature } from "./webhook-signature";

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
