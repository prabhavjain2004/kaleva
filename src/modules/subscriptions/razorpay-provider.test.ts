import { afterEach, describe, expect, it, vi } from "vitest";
import { RazorpayBillingProvider } from "./razorpay-provider";
import { signWebhookBody } from "./webhook-signature";

const keys = { keyId: "rzp_test_key", keySecret: "test_secret_value", webhookSecret: "hook_secret" };
const provider = new RazorpayBillingProvider(keys);
const PAYMENT_ID = "0194f6a0-6f1c-7c3e-9a55-3b1f2a9c0d11";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(response: Response | Error) {
  const fn = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("checkoutAvailable", () => {
  it("needs the keys and the webhook secret, so a payment can always be confirmed", () => {
    expect(provider.checkoutAvailable()).toBe(true);
    expect(new RazorpayBillingProvider({ ...keys, webhookSecret: null }).checkoutAvailable()).toBe(false);
    expect(new RazorpayBillingProvider({ ...keys, keySecret: null }).checkoutAvailable()).toBe(false);
    expect(new RazorpayBillingProvider({ ...keys, keyId: null }).checkoutAvailable()).toBe(false);
  });
});

describe("createPaymentOrder", () => {
  const input = { paymentId: PAYMENT_ID, organizationId: "org-1", amountPaise: 49900, description: "Kaleva subscription", customerEmail: null };

  it("asks Razorpay for an order for exactly the server's amount and points to the pay page", async () => {
    const fetchFn = stubFetch(Response.json({ id: "order_abc123", amount: 49900, currency: "INR" }));
    const order = await provider.createPaymentOrder(input);
    expect(order).toEqual({ providerOrderId: "order_abc123", checkoutUrl: `/app/plan/pay/${PAYMENT_ID}` });

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/orders");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("rzp_test_key:test_secret_value").toString("base64")}`);
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ amount: 49900, currency: "INR", receipt: PAYMENT_ID });
    expect(body.notes).toEqual({ kaleva_payment_id: PAYMENT_ID, organization_id: "org-1" });
  });

  it("refuses, without leaking details, when Razorpay says no", async () => {
    stubFetch(new Response("secret details", { status: 401 }));
    await expect(provider.createPaymentOrder(input)).rejects.toMatchObject({ code: "unavailable" });
    await expect(provider.createPaymentOrder(input)).rejects.not.toThrow(/secret details/);
  });

  it("refuses a reply for a different amount than was asked", async () => {
    stubFetch(Response.json({ id: "order_abc123", amount: 100 }));
    await expect(provider.createPaymentOrder(input)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses a reply that is not an order", async () => {
    stubFetch(Response.json({ id: "something_else", amount: 49900 }));
    await expect(provider.createPaymentOrder(input)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("says the service is unreachable when the network fails", async () => {
    stubFetch(new Error("offline"));
    await expect(provider.createPaymentOrder(input)).rejects.toMatchObject({ code: "unavailable" });
  });

  it("does nothing without keys", async () => {
    const fetchFn = stubFetch(Response.json({}));
    await expect(new RazorpayBillingProvider({ ...keys, keyId: null }).createPaymentOrder(input)).rejects.toMatchObject({ code: "unavailable" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("webhook signature", () => {
  const raw = JSON.stringify({ event: "order.paid" });
  it("accepts only the signature made with the webhook secret", () => {
    expect(provider.verifyWebhookSignature(raw, signWebhookBody(raw, "hook_secret"), "hook_secret")).toBe(true);
    expect(provider.verifyWebhookSignature(raw, signWebhookBody(raw, "another"), "hook_secret")).toBe(false);
    expect(provider.verifyWebhookSignature(raw + " ", signWebhookBody(raw, "hook_secret"), "hook_secret")).toBe(false);
    expect(provider.verifyWebhookSignature(raw, "", "hook_secret")).toBe(false);
  });
});

describe("parseWebhook", () => {
  const meta = { eventId: "evt_1" };
  const body = (event: string, payload: unknown) => JSON.stringify({ entity: "event", account_id: "acc_1", event, payload, created_at: 1 });

  it("reads order.paid as a succeeded payment, named by Razorpay's order and payment ids", () => {
    const raw = body("order.paid", {
      payment: { entity: { id: "pay_1", amount: 49900, order_id: "order_1", notes: [] } },
      order: { entity: { id: "order_1", amount: 49900, amount_paid: 49900, notes: { kaleva_payment_id: "ignored" } } },
    });
    expect(provider.parseWebhook(raw, meta)).toEqual({
      id: "evt_1",
      type: "payment.succeeded",
      ref: { orderId: "order_1" },
      providerPaymentId: "pay_1",
      amountPaise: 49900,
    });
  });

  it("never takes the restaurant or payment from the message's own notes", () => {
    const raw = body("order.paid", {
      payment: { entity: { id: "pay_1", amount: 49900, order_id: "order_1", notes: { organization_id: "other-org" } } },
      order: { entity: { id: "order_1", notes: { organization_id: "other-org", kaleva_payment_id: "other-payment" } } },
    });
    const event = provider.parseWebhook(raw, meta);
    expect(event).not.toHaveProperty("organizationId");
    expect(event).not.toHaveProperty("paymentId");
  });

  it("reads payment.failed with the reason", () => {
    const raw = body("payment.failed", { payment: { entity: { id: "pay_2", order_id: "order_2", error_description: "Payment declined by bank" } } });
    expect(provider.parseWebhook(raw, meta)).toEqual({ id: "evt_1", type: "payment.failed", ref: { orderId: "order_2" }, reason: "Payment declined by bank" });
  });

  it("reads refund.processed against Razorpay's payment id", () => {
    const raw = body("refund.processed", { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 49900 } }, payment: { entity: { id: "pay_1", notes: [] } } });
    expect(provider.parseWebhook(raw, meta)).toEqual({
      id: "evt_1",
      type: "payment.refunded",
      ref: { providerPaymentId: "pay_1" },
      providerRefundId: "rfnd_1",
      amountPaise: 49900,
    });
  });

  it("ignores events it does not use", () => {
    for (const event of ["payment.captured", "payment.authorized", "order.created", "payment_link.paid"]) {
      expect(provider.parseWebhook(body(event, { payment: { entity: { id: "pay_1", order_id: "order_1", amount: 1 } } }), meta), event).toBeNull();
    }
  });

  it("ignores messages that are not what was expected", () => {
    expect(provider.parseWebhook("not json", meta)).toBeNull();
    expect(provider.parseWebhook("[]", meta)).toBeNull();
    expect(provider.parseWebhook(body("order.paid", { payment: { entity: { id: "pay_1", amount: -5, order_id: "order_1" } } }), meta)).toBeNull();
    expect(provider.parseWebhook(body("order.paid", { payment: { entity: { amount: 5, order_id: "order_1" } } }), meta)).toBeNull();
    expect(provider.parseWebhook(body("refund.processed", { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 0 } } }), meta)).toBeNull();
  });

  it("makes a stable id from the body when Razorpay sent none, so a redelivery matches", () => {
    const raw = body("payment.failed", { payment: { entity: { id: "pay_2", order_id: "order_2" } } });
    const a = provider.parseWebhook(raw, { eventId: null });
    const b = provider.parseWebhook(raw, { eventId: null });
    expect(a?.id).toMatch(/^body_[0-9a-f]{40}$/);
    expect(a?.id).toBe(b?.id);
  });
});

describe("createAutopay", () => {
  const input = { autopayId: PAYMENT_ID, organizationId: "org-1", amountPaise: 49900, periodDays: 30, startAt: null, description: "Kaleva subscription" };
  const reply = (...bodies: unknown[]) => {
    let i = 0;
    const fn = vi.fn(async () => Response.json(bodies[i++] ?? {}));
    vi.stubGlobal("fetch", fn);
    return fn;
  };
  const bodyOf = (fn: ReturnType<typeof reply>, call: number) => JSON.parse(((fn.mock.calls[call] as unknown as [string, RequestInit])[1].body as string));

  it("makes a 30-day plan for the amount and a subscription on it", async () => {
    const fn = reply({ id: "plan_ABCDEFGH123456" }, { id: "sub_XYZ123", status: "created" });
    const made = await provider.createAutopay(input);
    expect(made).toEqual({ providerPlanId: "plan_ABCDEFGH123456", providerSubscriptionId: "sub_XYZ123" });
    expect((fn.mock.calls[0] as unknown as [string])[0]).toBe("https://api.razorpay.com/v1/plans");
    expect(bodyOf(fn, 0)).toMatchObject({ period: "daily", interval: 30, item: { amount: 49900, currency: "INR" } });
    expect((fn.mock.calls[1] as unknown as [string])[0]).toBe("https://api.razorpay.com/v1/subscriptions");
    const sub = bodyOf(fn, 1);
    expect(sub).toMatchObject({ plan_id: "plan_ABCDEFGH123456", total_count: 60, customer_notify: true });
    expect(sub).not.toHaveProperty("start_at");
  });

  it("starts the first charge later only when that is comfortably in the future", async () => {
    const later = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const fn = reply({ id: "plan_ABCDEFGH123456" }, { id: "sub_XYZ123" });
    await provider.createAutopay({ ...input, startAt: later });
    expect(bodyOf(fn, 1).start_at).toBe(Math.floor(later.getTime() / 1000));

    const soon = reply({ id: "plan_ABCDEFGH123456" }, { id: "sub_XYZ123" });
    await provider.createAutopay({ ...input, startAt: new Date(Date.now() + 5 * 60 * 1000) });
    expect(bodyOf(soon, 1)).not.toHaveProperty("start_at");
  });

  it("refuses replies that are not a plan and a subscription", async () => {
    reply({ id: "not_a_plan" });
    await expect(provider.createAutopay(input)).rejects.toMatchObject({ code: "unavailable" });
    reply({ id: "plan_ABCDEFGH123456" }, { id: "nope" });
    await expect(provider.createAutopay(input)).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("fetchAutopayStatus", () => {
  it("reads the subscription with a plain GET and maps its status and next charge", async () => {
    const fn = stubFetch(Response.json({ id: "sub_ABC123", status: "authenticated", charge_at: 1900000000 }));
    expect(await provider.fetchAutopayStatus("sub_ABC123")).toEqual({ status: "authenticated", nextChargeAt: new Date(1900000000 * 1000) });
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/subscriptions/sub_ABC123");
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
  });

  it("says nothing for a subscription that is not approved yet, and drops one that expired", async () => {
    stubFetch(Response.json({ id: "sub_ABC123", status: "created" }));
    expect(await provider.fetchAutopayStatus("sub_ABC123")).toBeNull();
    stubFetch(Response.json({ id: "sub_ABC123", status: "expired" }));
    expect(await provider.fetchAutopayStatus("sub_ABC123")).toMatchObject({ status: "cancelled" });
  });

  it("ignores a reply about a different subscription, and refuses an id that is not Razorpay's shape", async () => {
    stubFetch(Response.json({ id: "sub_OTHER", status: "active" }));
    expect(await provider.fetchAutopayStatus("sub_ABC123")).toBeNull();
    const fn = stubFetch(Response.json({}));
    expect(await provider.fetchAutopayStatus("sub_x/../../orders")).toBeNull();
    expect(fn).not.toHaveBeenCalled();
  });

  it("fails plainly when Razorpay cannot be reached", async () => {
    stubFetch(new Response("down", { status: 500 }));
    await expect(provider.fetchAutopayStatus("sub_ABC123")).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("cancelAutopay", () => {
  it("stops it at once, never at the end of a cycle", async () => {
    const fn = stubFetch(Response.json({ status: "cancelled" }));
    await provider.cancelAutopay("sub_ABC123");
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/subscriptions/sub_ABC123/cancel");
    expect(JSON.parse(init.body as string)).toEqual({ cancel_at_cycle_end: false });
  });

  it("counts one that is already cancelled as done, but not any other refusal", async () => {
    stubFetch(new Response(JSON.stringify({ error: { description: "This subscription has already been cancelled" } }), { status: 400 }));
    await expect(provider.cancelAutopay("sub_ABC123")).resolves.toBeUndefined();
    stubFetch(new Response("down", { status: 500 }));
    await expect(provider.cancelAutopay("sub_ABC123")).rejects.toMatchObject({ code: "unavailable" });
    stubFetch(new Response(JSON.stringify({ error: { description: "Bad request" } }), { status: 400 }));
    await expect(provider.cancelAutopay("sub_ABC123")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("only lets a subscription id through to the web address", async () => {
    const fn = stubFetch(Response.json({}));
    await expect(provider.cancelAutopay("sub_x/../../orders")).rejects.toMatchObject({ code: "unavailable" });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("refundPayment", () => {
  it("refunds the amount and returns Razorpay's refund id", async () => {
    const fn = stubFetch(Response.json({ id: "rfnd_ABC", amount: 49900, status: "processed" }));
    expect(await provider.refundPayment("pay_ABC123", 49900, "autopay-stop-1")).toEqual({ providerRefundId: "rfnd_ABC" });
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.razorpay.com/v1/payments/pay_ABC123/refund");
    expect(JSON.parse(init.body as string)).toMatchObject({ amount: 49900, speed: "normal", receipt: "autopay-stop-1" });
  });

  it("treats a payment that is already fully refunded as done", async () => {
    stubFetch(new Response(JSON.stringify({ error: { description: "The payment has been fully refunded already." } }), { status: 400 }));
    expect(await provider.refundPayment("pay_ABC123", 49900, "r")).toEqual({ providerRefundId: null });
  });

  it("fails loudly otherwise, so the caller tries again", async () => {
    stubFetch(new Response("down", { status: 500 }));
    await expect(provider.refundPayment("pay_ABC123", 49900, "r")).rejects.toMatchObject({ code: "unavailable" });
    stubFetch(Response.json({ id: "something" }));
    await expect(provider.refundPayment("pay_ABC123", 49900, "r")).rejects.toMatchObject({ code: "unavailable" });
  });
});

describe("parseWebhook for autopay", () => {
  const meta = { eventId: "evt_9" };
  const body = (event: string, payload: unknown) => JSON.stringify({ entity: "event", event, payload, created_at: 1 });
  const sub = (status: string) => ({ subscription: { entity: { id: "sub_1", status, charge_at: 1900000000 } } });

  it("reads each subscription status", () => {
    const expected: Record<string, string> = {
      "subscription.authenticated": "authenticated",
      "subscription.activated": "active",
      "subscription.pending": "pending",
      "subscription.halted": "halted",
      "subscription.cancelled": "cancelled",
      "subscription.completed": "completed",
    };
    for (const [event, status] of Object.entries(expected)) {
      expect(provider.parseWebhook(body(event, sub("x")), meta), event).toEqual({
        id: "evt_9",
        type: "autopay.status",
        ref: { providerSubscriptionId: "sub_1" },
        status,
        nextChargeAt: new Date(1900000000 * 1000),
      });
    }
  });

  it("reads a charge with Razorpay's payment id and the amount", () => {
    const raw = body("subscription.charged", { ...sub("active"), payment: { entity: { id: "pay_c1", amount: 49900, order_id: "order_inv" } } });
    expect(provider.parseWebhook(raw, meta)).toEqual({
      id: "evt_9",
      type: "autopay.charged",
      ref: { providerSubscriptionId: "sub_1" },
      providerPaymentId: "pay_c1",
      amountPaise: 49900,
      nextChargeAt: new Date(1900000000 * 1000),
    });
  });

  it("ignores a charge without a payment or amount, and unknown subscription events", () => {
    expect(provider.parseWebhook(body("subscription.charged", sub("active")), meta)).toBeNull();
    expect(provider.parseWebhook(body("subscription.charged", { ...sub("active"), payment: { entity: { id: "pay_c1", amount: 0 } } }), meta)).toBeNull();
    expect(provider.parseWebhook(body("subscription.updated", sub("active")), meta)).toBeNull();
    expect(provider.parseWebhook(body("subscription.activated", { subscription: { entity: { status: "active" } } }), meta)).toBeNull();
  });
});
