import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/observability/logger";
import type {
  AutopayEventStatus,
  AutopayInput,
  BillingProvider,
  ParsedBillingEvent,
  PaymentOrderInput,
  WebhookMeta,
} from "./billing-provider";
import { verifyHmacSignature } from "./webhook-signature";

/**
 * Razorpay as the subscription payment provider, using website checkout (Standard Checkout).
 *
 * One-time payment: the server creates a Razorpay Order for the amount it worked out (never an amount from the browser), the pay
 * page opens Razorpay's checkout popup for that order, and the payment is believed only when Razorpay's signed webhook says the
 * order is paid. The popup's own "success" callback proves nothing and changes nothing.
 *
 * Autopay: the server creates a Razorpay plan and subscription for the amount it worked out, the pay page opens the same popup for
 * it so the owner can approve the mandate, and Razorpay then charges every cycle. Each charge arrives as a signed
 * `subscription.charged` webhook.
 *
 * Webhook events used: `order.paid`, `payment.failed`, `refund.processed`, and for autopay `subscription.authenticated`,
 * `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled` and
 * `subscription.completed`. Every other event is ignored. Events are matched to Kaleva's records by Razorpay's own ids (order,
 * payment or subscription), never by anything the browser could send.
 */

const API = "https://api.razorpay.com/v1";
const TIMEOUT_MS = 15_000;
/** The provider wants a number of cycles up front. 60 cycles of 30 days is about five years, after which the owner approves again. */
const AUTOPAY_CYCLES = 60;
/** Razorpay needs a start time that is in the future. Closer than this, the first charge simply starts at once. */
const MIN_FUTURE_START_MS = 60 * 60 * 1000;

type Keys = { keyId: string | null; keySecret: string | null; webhookSecret: string | null };

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const text = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const wholeNumber = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const fromUnix = (v: unknown): Date | null => {
  const n = wholeNumber(v);
  return n && n > 0 ? new Date(n * 1000) : null;
};

/** `payload.<name>.entity`, or null. */
function entity(payload: Record<string, unknown> | null, name: string): Record<string, unknown> | null {
  return obj(obj(payload?.[name])?.entity);
}

const SUBSCRIPTION_STATUS: Record<string, AutopayEventStatus> = {
  "subscription.authenticated": "authenticated",
  "subscription.activated": "active",
  "subscription.pending": "pending",
  "subscription.halted": "halted",
  "subscription.cancelled": "cancelled",
  "subscription.completed": "completed",
};

export class RazorpayBillingProvider implements BillingProvider {
  readonly name = "razorpay";
  readonly supportsAutopay = true;

  constructor(private readonly keys: Keys) {}

  /** Payment can start only when it can also be confirmed: the keys and the webhook secret must all be there. */
  checkoutAvailable(): boolean {
    return Boolean(this.keys.keyId && this.keys.keySecret && this.keys.webhookSecret);
  }

  /**
   * One request to Razorpay. A failure never leaks Razorpay's reply to the person: it goes to the log as a status only, and the
   * person gets a plain message. The reply is returned as a plain object, or the call throws.
   */
  private async call(
    path: string,
    /** The request body. `undefined` makes it a read (GET) with no body. */
    body: unknown,
    failure: string,
    /** A refusal that means the thing is already as asked (already stopped, already refunded). It is returned, not thrown. */
    tolerate?: (status: number, reply: string) => boolean,
  ): Promise<Record<string, unknown>> {
    const { keyId, keySecret } = this.keys;
    if (!keyId || !keySecret) throw new AppError("unavailable", "Online payment is not available yet. Please contact Kaleva to renew.");
    let response: Response;
    try {
      const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
      response = await fetch(`${API}${path}`, {
        ...(body === undefined
          ? { method: "GET", headers: { Authorization: auth } }
          : { method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      logger.warn("razorpay request failed", { path: path.split("/")[1], reason: error instanceof Error ? error.name : "unknown" });
      throw new AppError("unavailable", "We could not reach the payment service. Please try again in a moment.");
    }
    if (!response.ok) {
      if (tolerate && tolerate(response.status, await response.text().catch(() => ""))) return { tolerated: true };
      logger.warn("razorpay refused the request", { path: path.split("/")[1], status: response.status });
      throw new AppError("unavailable", failure);
    }
    const reply = obj(await response.json().catch(() => null));
    if (!reply) throw new AppError("unavailable", failure);
    return reply;
  }

  async createPaymentOrder(input: PaymentOrderInput): Promise<{ providerOrderId: string; checkoutUrl: string }> {
    const failure = "We could not start the payment. Please try again in a moment.";
    const order = await this.call(
      "/orders",
      {
        amount: input.amountPaise,
        currency: "INR",
        // Kaleva's payment id (a UUID, 36 characters) fits Razorpay's 40-character receipt limit.
        receipt: input.paymentId,
        notes: { kaleva_payment_id: input.paymentId, organization_id: input.organizationId },
      },
      failure,
    );
    const orderId = text(order.id);
    if (!orderId || !orderId.startsWith("order_") || wholeNumber(order.amount) !== input.amountPaise) {
      logger.warn("razorpay order reply was not what was asked for");
      throw new AppError("unavailable", failure);
    }
    return { providerOrderId: orderId, checkoutUrl: `/app/plan/pay/${input.paymentId}` };
  }

  async createAutopay(input: AutopayInput): Promise<{ providerPlanId: string; providerSubscriptionId: string }> {
    const failure = "We could not set up autopay. Please try again in a moment.";
    // A plan is a price and a rhythm. "daily" with an interval of 30 is every 30 days, the same 30 days an outlet is paid for.
    const plan = await this.call(
      "/plans",
      {
        period: "daily",
        interval: input.periodDays,
        item: { name: "Kaleva subscription", amount: input.amountPaise, currency: "INR", description: input.description.slice(0, 250) },
        notes: { kaleva_autopay_id: input.autopayId },
      },
      failure,
    );
    const planId = text(plan.id);
    if (!planId || !planId.startsWith("plan_")) throw new AppError("unavailable", failure);

    const startAt = input.startAt && input.startAt.getTime() - Date.now() > MIN_FUTURE_START_MS ? input.startAt : null;
    const subscription = await this.call(
      "/subscriptions",
      {
        plan_id: planId,
        total_count: AUTOPAY_CYCLES,
        quantity: 1,
        customer_notify: true,
        ...(startAt ? { start_at: Math.floor(startAt.getTime() / 1000) } : {}),
        notes: { kaleva_autopay_id: input.autopayId, organization_id: input.organizationId },
      },
      failure,
    );
    const subscriptionId = text(subscription.id);
    if (!subscriptionId || !subscriptionId.startsWith("sub_")) throw new AppError("unavailable", failure);
    return { providerPlanId: planId, providerSubscriptionId: subscriptionId };
  }

  /**
   * Asks Razorpay where a subscription has got to. This is the same fact its webhook would tell us, read with Kaleva's own secret key
   * instead of waiting for a message, so an approval whose message was lost (a webhook not switched on, a delivery that failed) is
   * still found. A status that means nothing for Kaleva (not yet approved, paused) is null.
   */
  async fetchAutopayStatus(providerSubscriptionId: string): Promise<{ status: AutopayEventStatus; nextChargeAt: Date | null } | null> {
    if (!/^sub_[A-Za-z0-9]+$/.test(providerSubscriptionId)) return null;
    const subscription = await this.call(`/subscriptions/${providerSubscriptionId}`, undefined, "We could not check autopay just now.");
    // The reply must be about the subscription asked for, never another one.
    if (text(subscription.id) !== providerSubscriptionId) return null;
    const raw = text(subscription.status);
    // A subscription that ran out before it was approved is as good as dropped.
    const status = raw === "expired" ? "cancelled" : raw ? SUBSCRIPTION_STATUS[`subscription.${raw}`] : undefined;
    if (!status) return null;
    return { status, nextChargeAt: fromUnix(subscription.charge_at) };
  }

  /**
   * Stops the subscription at once, never at the end of a cycle. Access in Kaleva is decided by the paid-through dates, so the owner
   * keeps every day already paid for, and nothing can be charged after this. Already cancelled counts as done.
   */
  async cancelAutopay(providerSubscriptionId: string): Promise<void> {
    // The id comes from our own database, but it goes into a web address, so only the characters Razorpay uses are let through.
    if (!/^sub_[A-Za-z0-9]+$/.test(providerSubscriptionId)) throw new AppError("unavailable", "We could not stop autopay. Please contact us.");
    await this.call(
      `/subscriptions/${providerSubscriptionId}/cancel`,
      { cancel_at_cycle_end: false },
      "We could not stop autopay just now. Please try again, or contact us at info@nexgenfc.tech.",
      (status, reply) => status === 400 && /cancelled|canceled|completed|expired/i.test(reply),
    );
  }

  async refundPayment(providerPaymentId: string, amountPaise: number, reference: string): Promise<{ providerRefundId: string | null }> {
    if (!/^pay_[A-Za-z0-9]+$/.test(providerPaymentId)) throw new AppError("unavailable", "We could not refund the payment. Please contact us.");
    const reply = await this.call(
      `/payments/${providerPaymentId}/refund`,
      { amount: amountPaise, speed: "normal", receipt: reference.slice(0, 40), notes: { reason: "Autopay had been stopped" } },
      "We could not refund the payment just now.",
      (status, text) => status === 400 && /fully refunded/i.test(text),
    );
    if (reply.tolerated) return { providerRefundId: null };
    const id = text(reply.id);
    if (!id || !id.startsWith("rfnd_")) throw new AppError("unavailable", "We could not refund the payment just now.");
    return { providerRefundId: id };
  }

  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
    return verifyHmacSignature(rawBody, signature, secret);
  }

  parseWebhook(rawBody: string, meta: WebhookMeta): ParsedBillingEvent | null {
    let body: Record<string, unknown> | null;
    try {
      body = obj(JSON.parse(rawBody));
    } catch {
      return null;
    }
    const event = text(body?.event);
    const payload = obj(body?.payload);
    if (!event || !payload) return null;
    // Razorpay sends a unique id with every delivery. Without one, the id is made from the body, so a redelivery still matches.
    const id = meta.eventId ?? `body_${createHash("sha256").update(rawBody).digest("hex").slice(0, 40)}`;

    if (event.startsWith("subscription.")) return this.parseSubscriptionEvent(id, event, payload);

    switch (event) {
      case "order.paid": {
        const payment = entity(payload, "payment");
        const order = entity(payload, "order");
        const orderId = text(order?.id) ?? text(payment?.order_id);
        const providerPaymentId = text(payment?.id);
        const amount = wholeNumber(payment?.amount);
        if (!orderId || !providerPaymentId || amount === null) return null;
        return { id, type: "payment.succeeded", ref: { orderId }, providerPaymentId, amountPaise: amount };
      }
      case "payment.failed": {
        const payment = entity(payload, "payment");
        const orderId = text(payment?.order_id);
        if (!orderId) return null;
        const reason = text(payment?.error_description);
        return { id, type: "payment.failed", ref: { orderId }, reason: reason ? reason.slice(0, 300) : null };
      }
      case "refund.processed": {
        const refund = entity(payload, "refund");
        const providerRefundId = text(refund?.id);
        const providerPaymentId = text(refund?.payment_id);
        const amount = wholeNumber(refund?.amount);
        if (!providerRefundId || !providerPaymentId || amount === null || amount <= 0) return null;
        return { id, type: "payment.refunded", ref: { providerPaymentId }, providerRefundId, amountPaise: amount };
      }
      default:
        return null;
    }
  }

  private parseSubscriptionEvent(id: string, event: string, payload: Record<string, unknown>): ParsedBillingEvent | null {
    const subscription = entity(payload, "subscription");
    const providerSubscriptionId = text(subscription?.id);
    if (!providerSubscriptionId) return null;
    const nextChargeAt = fromUnix(subscription?.charge_at);

    if (event === "subscription.charged") {
      const payment = entity(payload, "payment");
      const providerPaymentId = text(payment?.id);
      const amount = wholeNumber(payment?.amount);
      if (!providerPaymentId || amount === null || amount <= 0) return null;
      return { id, type: "autopay.charged", ref: { providerSubscriptionId }, providerPaymentId, amountPaise: amount, nextChargeAt };
    }
    const status = SUBSCRIPTION_STATUS[event];
    if (!status) return null;
    return { id, type: "autopay.status", ref: { providerSubscriptionId }, status, nextChargeAt };
  }
}
