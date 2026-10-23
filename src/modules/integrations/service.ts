import { createHmac, randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { decrypt, encrypt, hashToken } from "@/lib/crypto";
import { forSystem, withScope } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { registerOutboxConsumer } from "@/lib/outbox";
import { forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { bills, payments } from "@/modules/billing/schema";
import { assertBranchVisible } from "@/modules/tenancy";
import {
  API_KEY_SCOPES,
  WEBHOOK_EVENTS,
  apiKeys,
  webhookDeliveries,
  webhookEndpoints,
  type ApiKeyScope,
  type WebhookEventName,
} from "./schema";
import { UnsafeUrlError, assertWebhookUrl, postSafely } from "./ssrf";

/**
 * API keys and outbound webhooks (Tech_9.6.1, PRD_9.6.1, UX_9.6.1). Everything here is Admin-only
 * (`integrations.manage`) and audited. Keys are shown once and stored as a hash. Webhooks are signed,
 * retried with backoff, switched off after repeated failure, and can only reach the public internet.
 */
function needAdmin(ctx: TenantContext): void {
  if (ctx.kind !== "admin") throw AppError.forbidden("Only an Admin can manage integrations.");
}

function dataKey(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) throw new Error("DATA_ENCRYPTION_KEY is missing or too short.");
  return value;
}

/* ---------- API keys ---------- */

export type ApiKeyView = {
  id: string;
  name: string;
  prefix: string;
  scopes: ApiKeyScope[];
  branchId: string | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export const listApiKeys = defineService(
  "integrations.listApiKeys",
  async (ctx: TenantContext): Promise<ApiKeyView[]> => {
    needAdmin(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
      return rows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        scopes: k.scopes as ApiKeyScope[],
        branchId: k.branchId,
        lastUsedAt: k.lastUsedAt,
        revokedAt: k.revokedAt,
        createdAt: k.createdAt,
      }));
    });
  },
);

/** Makes a key. The secret is returned here, once, and cannot be read again. */
export const createApiKey = defineService(
  "integrations.createApiKey",
  async (
    ctx: TenantContext,
    input: { name: string; scopes: string[]; branchId?: string },
  ): Promise<{ id: string; secret: string; prefix: string }> => {
    needAdmin(ctx);
    const name = input.name?.trim() ?? "";
    if (name.length < 2 || name.length > 60) throw AppError.validation("Enter a name of 2 to 60 characters.", { name: ["Enter a name of 2 to 60 characters."] });
    const scopes = [...new Set(input.scopes)];
    if (scopes.length === 0 || scopes.some((s) => !(API_KEY_SCOPES as readonly string[]).includes(s))) {
      throw AppError.validation("Choose what this key may do.", { scopes: ["Choose what this key may do."] });
    }
    if (scopes.includes("print:bridge") && !input.branchId) {
      throw AppError.validation("A printer key belongs to one outlet. Choose the outlet.", { branchId: ["Choose the outlet."] });
    }
    const secret = `kv_live_${randomBytes(32).toString("base64url")}`;
    return forTenant(ctx, async (tx) => {
      if (input.branchId) await assertBranchVisible(tx, input.branchId);
      const [row] = await tx
        .insert(apiKeys)
        .values({
          organizationId: ctx.orgId,
          name,
          prefix: secret.slice(0, 16),
          keyHash: hashToken(secret),
          scopes,
          branchId: input.branchId ?? null,
          createdById: ctx.userId,
        })
        .returning({ id: apiKeys.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "api_key.created",
        entity: { type: "api_key", id: row.id },
        after: { name, scopes, branchId: input.branchId ?? null },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id, secret, prefix: secret.slice(0, 16) };
    });
  },
);

export const revokeApiKey = defineService(
  "integrations.revokeApiKey",
  async (ctx: TenantContext, keyId: string): Promise<void> => {
    needAdmin(ctx);
    await forTenant(ctx, async (tx) => {
      const updated = await tx
        .update(apiKeys)
        .set({ revokedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(apiKeys.id, keyId), sql`${apiKeys.revokedAt} is null`))
        .returning({ id: apiKeys.id });
      if (updated.length === 0) throw AppError.notFound("Key not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "api_key.revoked",
        entity: { type: "api_key", id: keyId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export type ApiKeyAuth = { keyId: string; organizationId: string; branchId: string | null; scopes: ApiKeyScope[] };

/**
 * Checks a presented key (`Authorization: Bearer kv_live_...`). The same answer, null, for a
 * missing, unknown or revoked key. Only the hash is compared.
 */
export const authenticateApiKey = defineService(
  "integrations.authenticateApiKey",
  async (header: string | null): Promise<ApiKeyAuth | null> => {
    const match = /^Bearer (kv_live_[A-Za-z0-9_-]{43})$/.exec(header ?? "");
    if (!match) return null;
    const hash = hashToken(match[1]!);
    return forSystem(async (tx) => {
      const [key] = await tx.select().from(apiKeys).where(eq(apiKeys.keyHash, hash)).limit(1);
      if (!key || key.revokedAt) return null;
      const now = new Date();
      if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 60_000) {
        await tx.update(apiKeys).set({ lastUsedAt: now }).where(eq(apiKeys.id, key.id));
      }
      return { keyId: key.id, organizationId: key.organizationId, branchId: key.branchId, scopes: key.scopes as ApiKeyScope[] };
    });
  },
  { tenantScoped: false },
);

/* ---------- The sales feed (read:sales) ---------- */

export type SalesFeedRow = {
  paymentId: string;
  billId: string;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  method: string;
  amountPaise: number;
  businessDate: string;
  reference: string | null;
};

/** Payments for one business day, for accounting tools. Practice payments are left out. */
export const getSalesFeed = defineService(
  "integrations.getSalesFeed",
  async (auth: ApiKeyAuth, date: string): Promise<SalesFeedRow[]> => {
    if (!auth.scopes.includes("read:sales")) throw AppError.forbidden("This key cannot read sales.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw AppError.validation("Use a date like 2026-10-22.");
    return withScope({ orgId: auth.organizationId, branchIds: auth.branchId ? [auth.branchId] : "*", readOnly: true }, async (tx) => {
      const rows = await tx
        .select({ p: payments, invoiceNumber: bills.invoiceNumber, invoiceDate: bills.invoiceDate })
        .from(payments)
        .innerJoin(bills, eq(bills.id, payments.billId))
        .where(and(eq(payments.businessDate, date), eq(payments.isTest, false)))
        .orderBy(asc(payments.createdAt))
        .limit(5000);
      return rows.map(({ p, invoiceNumber, invoiceDate }) => ({
        paymentId: p.id,
        billId: p.billId,
        invoiceNumber,
        invoiceDate,
        method: p.method,
        amountPaise: p.amountPaise,
        businessDate: p.businessDate,
        reference: p.reference,
      }));
    });
  },
  { tenantScoped: false },
);

/* ---------- Webhooks ---------- */

export type WebhookEndpointView = {
  id: string;
  url: string;
  events: WebhookEventName[];
  description: string | null;
  active: boolean;
  consecutiveFailures: number;
};

export const MAX_CONSECUTIVE_FAILURES = 10;
export const MAX_DELIVERY_ATTEMPTS = 8;

export const listWebhookEndpoints = defineService(
  "integrations.listWebhookEndpoints",
  async (ctx: TenantContext): Promise<WebhookEndpointView[]> => {
    needAdmin(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(webhookEndpoints).orderBy(desc(webhookEndpoints.createdAt));
      return rows.map((e) => ({
        id: e.id,
        url: e.url,
        events: e.events as WebhookEventName[],
        description: e.description,
        active: e.active,
        consecutiveFailures: e.consecutiveFailures,
      }));
    });
  },
);

export const createWebhookEndpoint = defineService(
  "integrations.createWebhookEndpoint",
  async (
    ctx: TenantContext,
    input: { url: string; events: string[]; description?: string },
  ): Promise<{ id: string; secret: string }> => {
    needAdmin(ctx);
    let url: URL;
    try {
      url = assertWebhookUrl(input.url?.trim() ?? "");
    } catch (error) {
      throw AppError.validation(error instanceof UnsafeUrlError ? error.message : "That address does not look right.", {
        url: [error instanceof UnsafeUrlError ? error.message : "That address does not look right."],
      });
    }
    const events = [...new Set(input.events)];
    if (events.length === 0 || events.some((e) => !(WEBHOOK_EVENTS as readonly string[]).includes(e))) {
      throw AppError.validation("Choose what to send.", { events: ["Choose what to send."] });
    }
    const secret = `whsec_${randomBytes(24).toString("base64url")}`;
    return forTenant(ctx, async (tx) => {
      const existing = await tx.select({ id: webhookEndpoints.id }).from(webhookEndpoints).where(eq(webhookEndpoints.active, true));
      if (existing.length >= 10) throw AppError.rule("You can have up to 10 active webhook addresses.");
      const [row] = await tx
        .insert(webhookEndpoints)
        .values({
          organizationId: ctx.orgId,
          url: url.toString(),
          secretEncrypted: encrypt(secret, dataKey(), "webhook-secret"),
          events,
          description: input.description?.trim().slice(0, 200) || null,
          createdById: ctx.userId,
        })
        .returning({ id: webhookEndpoints.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "integration.connected",
        entity: { type: "webhook_endpoint", id: row.id },
        after: { host: url.hostname, events },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id, secret };
    });
  },
);

export const setWebhookEndpointActive = defineService(
  "integrations.setWebhookEndpointActive",
  async (ctx: TenantContext, endpointId: string, active: boolean): Promise<void> => {
    needAdmin(ctx);
    await forTenant(ctx, async (tx) => {
      const updated = await tx
        .update(webhookEndpoints)
        .set({ active, consecutiveFailures: active ? 0 : sql`${webhookEndpoints.consecutiveFailures}`, updatedAt: new Date() })
        .where(eq(webhookEndpoints.id, endpointId))
        .returning({ id: webhookEndpoints.id });
      if (updated.length === 0) throw AppError.notFound("Webhook address not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: active ? "integration.connected" : "integration.disconnected",
        entity: { type: "webhook_endpoint", id: endpointId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

function bodyFor(eventId: string, type: string, createdAt: Date, data: Record<string, unknown>): string {
  return JSON.stringify({ id: eventId, type, createdAt: createdAt.toISOString(), data });
}

/** Sends a test event to one address, so the Admin can see it work. Goes through the same queue and signing. */
export const sendTestWebhook = defineService(
  "integrations.sendTestWebhook",
  async (ctx: TenantContext, endpointId: string): Promise<void> => {
    needAdmin(ctx);
    await forTenant(ctx, async (tx) => {
      const [e] = await tx.select({ id: webhookEndpoints.id }).from(webhookEndpoints).where(eq(webhookEndpoints.id, endpointId)).limit(1);
      if (!e) throw AppError.notFound("Webhook address not found.");
      const eventId = `test_${randomBytes(6).toString("hex")}`;
      await tx.insert(webhookDeliveries).values({
        organizationId: ctx.orgId,
        endpointId,
        eventType: "ping",
        eventId,
        body: bodyFor(eventId, "ping", new Date(), { message: "This is a test from Kaleva." }),
      });
    });
  },
);

/** Call at the start of any job route that dispatches outbox events. Safe to call repeatedly. */
export function registerWebhookConsumer(): void {
  registerOutboxConsumer({
    name: "webhooks",
    handles: (type) => (WEBHOOK_EVENTS as readonly string[]).includes(type),
    handle: async (tx, event) => {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      if (payload.isTest === true) return;
      const endpoints = await tx
        .select({ id: webhookEndpoints.id, events: webhookEndpoints.events, createdAt: webhookEndpoints.createdAt })
        .from(webhookEndpoints)
        .where(and(eq(webhookEndpoints.organizationId, event.organizationId), eq(webhookEndpoints.active, true)));
      // An address only hears about what happens after it was added, never the history that a late sweep still holds.
      const wanted = endpoints.filter((e) => e.events.includes(event.type) && e.createdAt <= event.createdAt);
      if (wanted.length === 0) return;
      const body = bodyFor(event.id, event.type, event.createdAt, { ...payload, branchId: event.branchId });
      for (const e of wanted) {
        await tx
          .insert(webhookDeliveries)
          .values({ organizationId: event.organizationId, endpointId: e.id, eventType: event.type, eventId: event.id, body })
          .onConflictDoNothing();
      }
    },
  });
}

export function backoffSeconds(attempts: number): number {
  return Math.min(30 * 2 ** (attempts - 1), 6 * 60 * 60);
}

export function signWebhook(secret: string, timestamp: number, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export type WebhookRunResult = { claimed: number; delivered: number; retried: number; failed: number };

/** Sends due deliveries. Safe to run at the same time as itself: each delivery is claimed with a lock. */
export const processWebhookDeliveries = defineService(
  "integrations.processWebhookDeliveries",
  async (options: { limit?: number } = {}): Promise<WebhookRunResult> => {
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const now = new Date();
    const claimed = await forSystem(async (tx) => {
      const due = await tx
        .select()
        .from(webhookDeliveries)
        .where(and(eq(webhookDeliveries.status, "queued"), lte(webhookDeliveries.nextAttemptAt, now)))
        .orderBy(asc(webhookDeliveries.nextAttemptAt))
        .limit(limit)
        .for("update", { skipLocked: true });
      if (due.length > 0) {
        // Hold them for a few minutes so a second worker does not send the same ones.
        await tx
          .update(webhookDeliveries)
          .set({ nextAttemptAt: new Date(now.getTime() + 5 * 60_000), attempts: sql`${webhookDeliveries.attempts} + 1` })
          .where(inArray(webhookDeliveries.id, due.map((d) => d.id)));
      }
      return due.map((d) => ({ ...d, attempts: d.attempts + 1 }));
    });

    const result: WebhookRunResult = { claimed: claimed.length, delivered: 0, retried: 0, failed: 0 };
    for (const d of claimed) {
      const [endpoint] = await forSystem((tx) => tx.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, d.endpointId)).limit(1));
      let status: number | null = null;
      let error: string | null = null;
      if (!endpoint || !endpoint.active) {
        error = "The address was switched off.";
      } else {
        try {
          const url = assertWebhookUrl(endpoint.url);
          const secret = decrypt(endpoint.secretEncrypted, dataKey(), "webhook-secret");
          const timestamp = Math.floor(Date.now() / 1000);
          const sent = await postSafely(url, d.body, {
            "x-kaleva-event": d.eventType,
            "x-kaleva-delivery": d.id,
            "x-kaleva-signature": `t=${timestamp},v1=${signWebhook(secret, timestamp, d.body)}`,
          });
          status = sent.status;
          error = sent.error;
        } catch (e) {
          error = e instanceof UnsafeUrlError ? e.message : "Could not send.";
        }
      }
      const ok = status !== null && status >= 200 && status < 300;
      await forSystem(async (tx) => {
        if (ok) {
          await tx.update(webhookDeliveries).set({ status: "delivered", deliveredAt: new Date(), responseStatus: status, lastError: null, updatedAt: new Date() }).where(eq(webhookDeliveries.id, d.id));
          await tx.update(webhookEndpoints).set({ consecutiveFailures: 0 }).where(eq(webhookEndpoints.id, d.endpointId));
          return;
        }
        const giveUp = d.attempts >= MAX_DELIVERY_ATTEMPTS || !endpoint?.active;
        await tx
          .update(webhookDeliveries)
          .set({
            status: giveUp ? "failed" : "queued",
            responseStatus: status,
            lastError: (error ?? `The server answered ${status}.`).slice(0, 200),
            nextAttemptAt: new Date(Date.now() + backoffSeconds(d.attempts) * 1000),
            updatedAt: new Date(),
          })
          .where(eq(webhookDeliveries.id, d.id));
        if (giveUp && endpoint?.active) {
          const [after] = await tx
            .update(webhookEndpoints)
            .set({ consecutiveFailures: sql`${webhookEndpoints.consecutiveFailures} + 1` })
            .where(eq(webhookEndpoints.id, d.endpointId))
            .returning({ failures: webhookEndpoints.consecutiveFailures });
          if (after && after.failures >= MAX_CONSECUTIVE_FAILURES) {
            await tx.update(webhookEndpoints).set({ active: false }).where(eq(webhookEndpoints.id, d.endpointId));
            logger.warn("webhook address switched off after repeated failures", { endpointId: d.endpointId });
          }
        }
      });
      if (ok) result.delivered += 1;
      else if (d.attempts >= MAX_DELIVERY_ATTEMPTS || !endpoint?.active) result.failed += 1;
      else result.retried += 1;
    }
    return result;
  },
  { tenantScoped: false },
);
