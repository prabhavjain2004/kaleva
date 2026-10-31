import { createHmac, randomBytes } from "node:crypto";
import type { Tx } from "@/lib/db";
import { and, desc, eq } from "drizzle-orm";
import { emitEvent } from "@/lib/outbox";
import { forPublicReader, forSystem, withScope } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { devUiEnabled } from "@/lib/flags";
import { defineService } from "@/lib/http/pipeline";
import { isUuid } from "@/lib/id";
import { signValue, verifyValue } from "@/lib/signed";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { featureFlagOverrides, featureFlags, markWebhookProcessed, recordWebhookEvent, verifyHmacSignature } from "@/modules/subscriptions";
import { tables } from "@/modules/tables/schema";
import { organizations } from "@/modules/tenancy/schema";
import { orders, tableSessions } from "@/modules/orders/schema";
import { recordPaymentTx } from "./payments";
import { bills, onlinePaymentAttempts } from "./schema";
import { addLateOrdersToFrozenBillTx, recalculateBillTx } from "./service";

/**
 * Online customer payments (Tech_8.4). A guest (or the cashier for them) opens a pay link, the
 * gateway takes the money, and a *verified webhook* records it. A redirect or a success page never
 * marks a bill paid (Tech_8.4.1).
 *
 * The gateway-account decision (each restaurant its own account, or Kaleva collecting and
 * splitting) is still open (braindump Q8, task 8.4.1). The flow is therefore built behind the
 * `OnlinePaymentProvider` interface with a generic provider. In production the feature stays off
 * until a gateway adapter and its secret exist; only a sandbox (`ENABLE_DEV_UI`) can simulate a
 * payment, and it goes through the same signed-webhook path a real gateway would.
 */
export const ONLINE_FLAG = "online_payments_upi";
const PAY_LINK_PURPOSE = "pay-link";
const PAY_LINK_TTL_MS = 30 * 60 * 1000;
const ATTEMPT_TTL_MS = 15 * 60 * 1000;
const PROVIDER = "generic";

export type GatewayEvent = {
  id: string;
  type: "payment.captured" | "payment.failed";
  providerOrderId: string;
  providerPaymentId: string;
  amountPaise: number;
  reason: string | null;
};

export interface OnlinePaymentProvider {
  readonly name: string;
  /** True when the gateway offers a hosted checkout the guest can be sent to. The generic provider has none. */
  readonly hasCheckout: boolean;
  createOrder(input: { attemptId: string; amountPaise: number; receipt: string }): Promise<{ providerOrderId: string }>;
  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean;
  parseWebhook(rawBody: string): GatewayEvent | null;
  refund(input: { providerPaymentId: string; amountPaise: number; idempotencyKey: string }): Promise<{ providerRefundId: string }>;
}

class GenericOnlinePaymentProvider implements OnlinePaymentProvider {
  readonly name = PROVIDER;
  readonly hasCheckout = false;
  async createOrder(input: { attemptId: string }): Promise<{ providerOrderId: string }> {
    return { providerOrderId: `order_${input.attemptId.replace(/-/g, "").slice(0, 16)}_${randomBytes(4).toString("hex")}` };
  }
  verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
    return verifyHmacSignature(rawBody, signature, secret);
  }
  parseWebhook(rawBody: string): GatewayEvent | null {
    let b: Record<string, unknown>;
    try {
      b = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return null;
    }
    if (
      typeof b.id !== "string" ||
      typeof b.providerOrderId !== "string" ||
      typeof b.providerPaymentId !== "string" ||
      typeof b.amountPaise !== "number" ||
      !Number.isInteger(b.amountPaise) ||
      b.amountPaise <= 0 ||
      (b.type !== "payment.captured" && b.type !== "payment.failed")
    ) {
      return null;
    }
    return {
      id: b.id,
      type: b.type,
      providerOrderId: b.providerOrderId,
      providerPaymentId: b.providerPaymentId,
      amountPaise: b.amountPaise,
      reason: typeof b.reason === "string" ? b.reason : null,
    };
  }
  async refund(input: { idempotencyKey: string }): Promise<{ providerRefundId: string }> {
    return { providerRefundId: `rfnd_${createHmac("sha256", "kaleva").update(input.idempotencyKey).digest("hex").slice(0, 16)}` };
  }
}

export function getOnlinePaymentProvider(): OnlinePaymentProvider {
  return new GenericOnlinePaymentProvider();
}

/**
 * Pay links are signed with their own secret, not the data-encryption key (issue #61): one secret should not do two jobs, and
 * rotating the encryption key must not break every link that is open.
 */
function secret(): string {
  const value = serverEnv().PAYLINK_SIGNING_SECRET;
  if (!value || value.length < 32) throw new Error("PAYLINK_SIGNING_SECRET is missing or too short.");
  return value;
}

/** `totalPaise` ties a link to the bill as it was when the link was made: if the bill changes, the old link stops working. */
type PayLinkPayload = { billId: string; branchId: string; organizationId: string; totalPaise: number };

export function readPayToken(token: string | null | undefined): PayLinkPayload | null {
  const parsed = verifyValue<PayLinkPayload>(token, secret(), PAY_LINK_PURPOSE);
  if (
    !parsed ||
    !isUuid(parsed.billId) ||
    !isUuid(parsed.organizationId) ||
    !isUuid(parsed.branchId) ||
    !Number.isInteger(parsed.totalPaise)
  ) {
    return null;
  }
  return parsed;
}

/**
 * Locks the bill and brings it up to date, so money is asked for against what is owed now and not against an old total
 * (issues #54, #32). A bill that already has a payment only takes in an order left off it. Returns null for an unknown bill.
 */
async function lockAndRefreshBill(tx: Tx, billId: string): Promise<typeof bills.$inferSelect | null> {
  const [locked] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
  if (!locked) return null;
  if (locked.status !== "void" && locked.status !== "paid") {
    if (locked.frozenAt) await addLateOrdersToFrozenBillTx(tx, locked);
    else await recalculateBillTx(tx, locked.id);
  }
  const [fresh] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
  return fresh ?? null;
}

async function hasOrderAwaitingConfirmation(tx: Tx, sessionId: string): Promise<boolean> {
  const [pending] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.tableSessionId, sessionId), eq(orders.status, "pending_confirmation")))
    .limit(1);
  return Boolean(pending);
}

/**
 * The switch for the whole feature: a gateway secret, a way for the guest to pay (a real gateway's
 * checkout, or the sandbox), and the flag on for this restaurant.
 */
async function onlinePaymentsEnabled(tx: Tx, orgId: string): Promise<boolean> {
  if (!serverEnv().PAYMENT_WEBHOOK_SECRET) return false;
  if (!getOnlinePaymentProvider().hasCheckout && !devUiEnabled(process.env)) return false;
  const [override] = await tx
    .select({ enabled: featureFlagOverrides.enabled })
    .from(featureFlagOverrides)
    .where(and(eq(featureFlagOverrides.organizationId, orgId), eq(featureFlagOverrides.flagKey, ONLINE_FLAG)))
    .limit(1);
  if (override) return override.enabled;
  const [flag] = await tx
    .select({ defaultBool: featureFlags.defaultBool })
    .from(featureFlags)
    .where(eq(featureFlags.key, ONLINE_FLAG))
    .limit(1);
  return flag?.defaultBool ?? false;
}

/* ---------- Cashier: make a pay link (UX_8.4) ---------- */

export type PayLink = { url: string; expiresAt: Date };

export const createPayLink = defineService(
  "billing.createPayLink",
  async (ctx: TenantContext, billId: string): Promise<PayLink> => {
    if (!can(ctx, "payments.record")) {
      throw AppError.forbidden("You do not have permission to record payments.");
    }
    return forTenant(ctx, async (tx) => {
      const [found] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
      if (!found) throw AppError.notFound("Bill not found.");
      if (!(await onlinePaymentsEnabled(tx, ctx.orgId))) {
        throw AppError.rule("Online payment is not switched on for this restaurant.");
      }
      // Work the bill out again first, so the link is for what is owed now (issue #54).
      const bill = await lockAndRefreshBill(tx, found.id);
      if (!bill) throw AppError.notFound("Bill not found.");
      if (bill.status === "void" || bill.status === "paid" || bill.duePaise <= 0) {
        throw AppError.rule("This bill has nothing left to pay.");
      }
      // The guest could pay, and the payment could then not be recorded while an order is waiting (issue #54).
      if (await hasOrderAwaitingConfirmation(tx, bill.tableSessionId)) {
        throw AppError.rule(
          "An order at this table is still waiting for confirmation. Confirm or decline it before sending a payment link.",
        );
      }
      const token = signValue(
        { billId: bill.id, branchId: bill.branchId, organizationId: bill.organizationId, totalPaise: bill.totalPaise },
        secret(),
        PAY_LINK_PURPOSE,
        PAY_LINK_TTL_MS,
      );
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "online_payment.created",
        entity: { type: "bill", id: bill.id },
        after: { duePaise: bill.duePaise },
        requestId: ctx.requestId ?? null,
      });
      return {
        url: `${serverEnv().APP_URL.replace(/\/$/, "")}/pay/${token}`,
        expiresAt: new Date(Date.now() + PAY_LINK_TTL_MS),
      };
    });
  },
);

export type OnlineAttemptView = {
  id: string;
  status: string;
  amountPaise: number;
  failureReason: string | null;
  createdAt: Date;
};

export const listOnlineAttempts = defineService(
  "billing.listOnlineAttempts",
  async (ctx: TenantContext, billId: string): Promise<OnlineAttemptView[]> => {
    if (!can(ctx, "billing.view")) throw AppError.forbidden("You do not have permission to see bills.");
    return forTenant(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(onlinePaymentAttempts)
        .where(eq(onlinePaymentAttempts.billId, billId))
        .orderBy(desc(onlinePaymentAttempts.createdAt))
        .limit(10);
      return rows.map((r) => ({
        id: r.id,
        status: r.status,
        amountPaise: r.amountPaise,
        failureReason: r.failureReason,
        createdAt: r.createdAt,
      }));
    });
  },
);

/* ---------- Guest: the pay page ---------- */

export type PayPageView = {
  restaurant: string;
  table: string;
  duePaise: number;
  totalPaise: number;
  status: "payable" | "paid" | "unavailable";
  online: boolean;
  sandbox: boolean;
};

/** Reads what the pay page shows. A bad, expired or unknown link answers the same way. */
export const getPayPage = defineService(
  "billing.getPayPage",
  async (token: string): Promise<PayPageView | null> => {
    const link = readPayToken(token);
    if (!link) return null;
    return forPublicReader(link.organizationId, async (tx) => {
      const [row] = await tx
        .select({
          totalPaise: bills.totalPaise,
          duePaise: bills.duePaise,
          status: bills.status,
          tableSessionId: bills.tableSessionId,
          restaurant: organizations.name,
          table: tables.label,
        })
        .from(bills)
        .innerJoin(organizations, eq(organizations.id, bills.organizationId))
        .innerJoin(tableSessions, eq(tableSessions.id, bills.tableSessionId))
        .innerJoin(tables, eq(tables.id, tableSessions.tableId))
        .where(eq(bills.id, link.billId))
        .limit(1);
      if (!row) return null;
      const online = await onlinePaymentsEnabled(tx, link.organizationId);
      // A bill that changed since the link was made, or one with an order still waiting, cannot be paid from this link.
      const changed =
        row.totalPaise !== link.totalPaise || (await hasOrderAwaitingConfirmation(tx, row.tableSessionId));
      return {
        restaurant: row.restaurant,
        table: row.table,
        totalPaise: row.totalPaise,
        duePaise: row.duePaise,
        status:
          row.status === "paid" || row.duePaise <= 0
            ? "paid"
            : row.status === "void" || changed
              ? "unavailable"
              : "payable",
        online,
        sandbox: online && devUiEnabled(process.env),
      };
    });
  },
  { tenantScoped: false },
);

export type StartedPayment = { attemptId: string; providerOrderId: string; amountPaise: number };

/** Creates (or reuses) the live attempt for what is due now. Money is never taken here. */
export const startOnlinePayment = defineService(
  "billing.startOnlinePayment",
  async (token: string): Promise<StartedPayment> => {
    const link = readPayToken(token);
    if (!link) throw AppError.notFound("This payment link has expired or is not valid.");
    const provider = getOnlinePaymentProvider();
    return withScope({ orgId: link.organizationId, branchIds: [link.branchId], system: true }, async (tx) => {
      if (!(await onlinePaymentsEnabled(tx, link.organizationId))) {
        throw AppError.rule("Online payment is not available. Please pay at the counter.");
      }
      const bill = await lockAndRefreshBill(tx, link.billId);
      if (!bill || bill.status === "void") throw AppError.notFound("This payment link has expired or is not valid.");
      if (bill.status === "paid" || bill.duePaise <= 0) throw AppError.rule("This bill is already paid.");
      // The link was made for a bill that has since changed, so what is owed no longer matches what the link was made for.
      if (bill.totalPaise !== link.totalPaise) {
        throw AppError.rule("The bill has changed since this link was made. Please ask the staff for a new payment link.");
      }
      if (await hasOrderAwaitingConfirmation(tx, bill.tableSessionId)) {
        throw AppError.rule(
          "An order at your table is still waiting for the restaurant to confirm it. Please ask the staff, then try again.",
        );
      }

      const now = new Date();
      const [live] = await tx
        .select()
        .from(onlinePaymentAttempts)
        .where(and(eq(onlinePaymentAttempts.billId, bill.id), eq(onlinePaymentAttempts.status, "created")))
        .orderBy(desc(onlinePaymentAttempts.createdAt))
        .limit(1);
      if (live && live.amountPaise === bill.duePaise && live.expiresAt > now) {
        return { attemptId: live.id, providerOrderId: live.providerOrderId, amountPaise: live.amountPaise };
      }
      if (live) {
        await tx
          .update(onlinePaymentAttempts)
          .set({ status: "expired", updatedAt: now })
          .where(and(eq(onlinePaymentAttempts.billId, bill.id), eq(onlinePaymentAttempts.status, "created")));
      }
      const attemptId = crypto.randomUUID();
      const order = await provider.createOrder({
        attemptId,
        amountPaise: bill.duePaise,
        receipt: bill.invoiceNumber ?? bill.id,
      });
      await tx.insert(onlinePaymentAttempts).values({
        id: attemptId,
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        provider: provider.name,
        providerOrderId: order.providerOrderId,
        amountPaise: bill.duePaise,
        expiresAt: new Date(now.getTime() + ATTEMPT_TTL_MS),
      });
      return { attemptId, providerOrderId: order.providerOrderId, amountPaise: bill.duePaise };
    });
  },
  { tenantScoped: false },
);

/* ---------- The gateway's webhook ---------- */

export type PaymentWebhookResult =
  | { outcome: "recorded" | "failed" | "refund_needed" | "ignored" | "duplicate"; eventId: string }
  | { outcome: "unparsed" };

async function applyGatewayEvent(
  event: GatewayEvent,
): Promise<"recorded" | "failed" | "refund_needed" | "ignored"> {
  const found = await forSystem((tx) =>
    tx
      .select({ id: onlinePaymentAttempts.id, organizationId: onlinePaymentAttempts.organizationId })
      .from(onlinePaymentAttempts)
      .where(and(eq(onlinePaymentAttempts.provider, PROVIDER), eq(onlinePaymentAttempts.providerOrderId, event.providerOrderId)))
      .limit(1),
  );
  const ref = found[0];
  if (!ref) return "ignored";

  return withScope({ orgId: ref.organizationId, branchIds: "*", system: true }, async (tx) => {
    const [attempt] = await tx.select().from(onlinePaymentAttempts).where(eq(onlinePaymentAttempts.id, ref.id)).for("update");
    if (!attempt) return "ignored";
    if (attempt.status === "paid") return "recorded";
    // Already flagged: another event for the same payment must not raise a second alert.
    if (attempt.status === "refund_needed") return "refund_needed";
    const now = new Date();

    if (event.type === "payment.failed") {
      await tx
        .update(onlinePaymentAttempts)
        .set({ status: "failed", failureReason: event.reason ?? "The payment did not go through.", providerPaymentId: event.providerPaymentId, updatedAt: now })
        .where(eq(onlinePaymentAttempts.id, attempt.id));
      return "failed";
    }

    // Money was captured. If we cannot apply it cleanly, the guest has paid and the bill is still open, so this is more than a
    // failure note: the attempt becomes a "refund needed" record, the audit trail and the outbox carry it, and the owners are
    // emailed (issue #54). Without that, the refund would wait for someone to open the attempt list.
    const refundNeeded = async (reason: string) => {
      await tx
        .update(onlinePaymentAttempts)
        .set({ status: "refund_needed", failureReason: reason, providerPaymentId: event.providerPaymentId, updatedAt: now })
        .where(eq(onlinePaymentAttempts.id, attempt.id));
      await audit(tx, {
        organizationId: attempt.organizationId,
        branchId: attempt.branchId,
        actor: { type: "system" },
        action: "online_payment.refund_needed",
        entity: { type: "online_payment_attempt", id: attempt.id },
        after: { billId: attempt.billId, amountPaise: event.amountPaise, providerPaymentId: event.providerPaymentId, reason },
      });
      await emitEvent(tx, {
        organizationId: attempt.organizationId,
        branchId: attempt.branchId,
        type: "online_payment.refund_needed",
        aggregateType: "online_payment_attempt",
        aggregateId: attempt.id,
        payload: { billId: attempt.billId, attemptId: attempt.id, amountPaise: event.amountPaise, reason },
        dedupeKey: `online-refund-needed:${attempt.id}`,
      });
      return "refund_needed" as const;
    };
    if (event.amountPaise !== attempt.amountPaise) {
      return refundNeeded(
        "The amount taken did not match the bill. Refund it at the gateway and ask the guest to pay again.",
      );
    }
    try {
      const result = await tx.transaction((sp) =>
        recordPaymentTx(sp, { type: "system" }, attempt.billId, {
          method: "online",
          amountPaise: event.amountPaise,
          reference: event.providerPaymentId,
          idempotencyKey: `online:${event.providerPaymentId}`,
        }),
      );
      await tx
        .update(onlinePaymentAttempts)
        .set({ status: "paid", paymentId: result.paymentId, providerPaymentId: event.providerPaymentId, failureReason: null, updatedAt: now })
        .where(eq(onlinePaymentAttempts.id, attempt.id));
      await audit(tx, {
        organizationId: attempt.organizationId,
        branchId: attempt.branchId,
        actor: { type: "system" },
        action: "online_payment.recorded",
        entity: { type: "online_payment_attempt", id: attempt.id },
        after: { billId: attempt.billId, amountPaise: event.amountPaise },
      });
      return "recorded";
    } catch (error) {
      if (error instanceof AppError) {
        return refundNeeded(
          `The guest paid online but the payment could not be recorded: ${error.message} Refund the online payment at the gateway.`,
        );
      }
      throw error;
    }
  });
}

export const handlePaymentWebhook = defineService(
  "billing.handlePaymentWebhook",
  async (rawBody: string, signature: string | null): Promise<PaymentWebhookResult> => {
    const webhookSecret = serverEnv().PAYMENT_WEBHOOK_SECRET;
    if (!webhookSecret) throw new AppError("unavailable", "Online payments are not configured.");
    const provider = getOnlinePaymentProvider();
    if (!signature || !provider.verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      throw AppError.unauthenticated("The signature is not valid.");
    }
    const event = provider.parseWebhook(rawBody);
    if (!event) return { outcome: "unparsed" };

    const recorded = await forSystem((tx) =>
      recordWebhookEvent(tx, { provider: `payments:${provider.name}`, eventId: event.id, eventType: event.type, payload: rawBody }),
    );
    if (recorded.status === "processed") return { outcome: "duplicate", eventId: event.id };
    try {
      const outcome = await applyGatewayEvent(event);
      await forSystem((tx) => markWebhookProcessed(tx, recorded.id));
      return { outcome, eventId: event.id };
    } catch (error) {
      await forSystem((tx) => markWebhookProcessed(tx, recorded.id, error instanceof Error ? error.message.slice(0, 500) : "failed")).catch(() => undefined);
      throw error;
    }
  },
  { tenantScoped: false },
);

/**
 * Sandbox only: plays the part of the gateway by sending the same signed webhook a real one would.
 * Refused unless the sandbox is switched on (`ENABLE_DEV_UI`), so it can never move money for real.
 */
export const simulateGatewayPayment = defineService(
  "billing.simulateGatewayPayment",
  async (token: string, outcome: "success" | "failure"): Promise<PaymentWebhookResult> => {
    if (!devUiEnabled(process.env)) throw AppError.notFound("Not found.");
    const link = readPayToken(token);
    if (!link) throw AppError.notFound("This payment link has expired or is not valid.");
    const webhookSecret = serverEnv().PAYMENT_WEBHOOK_SECRET;
    if (!webhookSecret) throw new AppError("unavailable", "Online payments are not configured.");

    const [attempt] = await withScope({ orgId: link.organizationId, branchIds: "*", system: true }, (tx) =>
      tx
        .select()
        .from(onlinePaymentAttempts)
        .where(and(eq(onlinePaymentAttempts.billId, link.billId), eq(onlinePaymentAttempts.status, "created")))
        .orderBy(desc(onlinePaymentAttempts.createdAt))
        .limit(1),
    );
    if (!attempt) throw AppError.rule("Start the payment first.");
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString("hex")}`,
      type: outcome === "success" ? "payment.captured" : "payment.failed",
      providerOrderId: attempt.providerOrderId,
      providerPaymentId: `pay_${randomBytes(8).toString("hex")}`,
      amountPaise: attempt.amountPaise,
      reason: outcome === "failure" ? "Declined in the sandbox" : undefined,
    });
    const signature = createHmac("sha256", webhookSecret).update(body).digest("hex");
    return handlePaymentWebhook(body, signature);
  },
  { tenantScoped: false },
);

export type OnlineSetupView = { available: boolean; attempts: OnlineAttemptView[] };

/** What the cashier screen needs: is online payment on, and how did earlier attempts on this bill end. */
export const getOnlinePaymentSetup = defineService(
  "billing.getOnlinePaymentSetup",
  async (ctx: TenantContext, billId: string): Promise<OnlineSetupView> => {
    if (!can(ctx, "billing.view")) throw AppError.forbidden("You do not have permission to see bills.");
    return forTenant(ctx, async (tx) => {
      const available = await onlinePaymentsEnabled(tx, ctx.orgId);
      const rows = await tx
        .select()
        .from(onlinePaymentAttempts)
        .where(eq(onlinePaymentAttempts.billId, billId))
        .orderBy(desc(onlinePaymentAttempts.createdAt))
        .limit(5);
      return {
        available,
        attempts: rows.map((r) => ({
          id: r.id,
          status: r.status,
          amountPaise: r.amountPaise,
          failureReason: r.failureReason,
          createdAt: r.createdAt,
        })),
      };
    });
  },
);
