import { createHash } from "node:crypto";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forSystem, withScope } from "@/lib/db/scope";
import { deliverEmail, type EmailMessage } from "@/lib/email";
import {
  dailyCloseMessage,
  exportReadyMessage,
  lowStockMessage,
  onlineRefundNeededMessage,
  serviceInvoiceMessage,
  staleSessionMessage,
  subscriptionNoticeMessage,
  tenantLifecycleMessage,
  type SubscriptionNoticeKind,
  type TenantLifecycleKind,
} from "@/lib/email/templates";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { isUuid } from "@/lib/id";
import { logger } from "@/lib/observability/logger";
import { registerOutboxConsumer, type OutboxEventRow } from "@/lib/outbox";
import { signValue, verifyValue } from "@/lib/signed";
import { users } from "@/modules/identity/schema";
import { branches, organizationMemberships, organizations } from "@/modules/tenancy/schema";
import { tables } from "@/modules/tables/schema";
import { emailJobs, emailUnsubscribes, type EmailAudience, type EmailCategory } from "./schema";

/**
 * Email jobs (Tech_7.6.1 to Tech_7.6.3, PRD_7.6.1). Outbox events become jobs. Jobs are sent
 * with retries and backoff, and one event sends one message even if it is delivered twice.
 *
 * Why not Inngest functions as the spec says: there is no Inngest account yet (H.4). The job
 * logic lives here as plain functions that a cron-called route (`/api/jobs/email`) runs. An
 * Inngest function can call `processEmailJobs` unchanged once the keys exist (braindump A58).
 */

export const MAX_EMAIL_ATTEMPTS = 6;
/** A job left in `sending` this long is taken as a crashed worker and picked up again. */
const SENDING_TIMEOUT_MS = 5 * 60 * 1000;
const UNSUBSCRIBE_PURPOSE = "email-unsubscribe";
const UNSUBSCRIBE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

export type EmailTemplateName =
  | "day_closed"
  | "day_reopened"
  | "stale_session"
  | "subscription_notice"
  | "tenant_lifecycle"
  | "export_ready"
  | "service_invoice"
  | "low_stock"
  | "online_refund_needed";

export type NewEmailJob = {
  organizationId: string;
  template: EmailTemplateName;
  audience: EmailAudience;
  userId?: string;
  category: EmailCategory;
  payload: Record<string, unknown>;
  dedupeKey: string;
};

export function hashEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** Queues a job inside the caller's transaction. Returns false when the same job already exists. */
export async function enqueueEmailJob(tx: Tx, job: NewEmailJob): Promise<boolean> {
  const rows = await tx
    .insert(emailJobs)
    .values({
      organizationId: job.organizationId,
      template: job.template,
      audience: job.audience,
      userId: job.userId ?? null,
      category: job.category,
      payload: job.payload,
      dedupeKey: job.dedupeKey,
    })
    .onConflictDoNothing({ target: emailJobs.dedupeKey })
    .returning({ id: emailJobs.id });
  return rows.length > 0;
}

/* ---------- Outbox events become jobs (Tech_7.6.3) ---------- */

const EVENT_TYPES = new Set([
  "daily_close.closed",
  "daily_close.reopened",
  "session.stale",
  "subscription.notice",
  "tenant.lifecycle",
  "export.ready",
  "subscription.invoice_issued",
  "stock.low",
  "online_payment.refund_needed",
]);

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}
function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function jobFromEvent(event: OutboxEventRow): NewEmailJob | null {
  const p = (event.payload ?? {}) as Record<string, unknown>;
  const key = event.dedupeKey ?? `${event.type}:${event.id}`;
  const base = { organizationId: event.organizationId, dedupeKey: `mail:${key}` };
  switch (event.type) {
    case "daily_close.closed":
      return {
        ...base,
        template: "day_closed",
        audience: "org_admins",
        category: "digest",
        payload: {
          branchId: event.branchId,
          businessDate: str(p.businessDate) ?? "",
          netSalesPaise: num(p.netSalesPaise),
          totalBilledPaise: num(p.totalBilledPaise),
          cashVariancePaise: num(p.variancePaise),
          openTables: num(p.openSessionsCount),
        },
      };
    case "daily_close.reopened":
      return {
        ...base,
        template: "day_reopened",
        audience: "org_admins",
        category: "digest",
        payload: { branchId: event.branchId, businessDate: str(p.businessDate) ?? "" },
      };
    case "session.stale":
      return {
        ...base,
        template: "stale_session",
        audience: "org_admins",
        category: "digest",
        payload: {
          branchId: event.branchId,
          tableId: str(p.tableId) ?? "",
          openedAt: str(p.openedAt) ?? "",
        },
      };
    case "subscription.notice":
      return {
        ...base,
        template: "subscription_notice",
        audience: "org_admins",
        category: "critical",
        payload: { kind: str(p.kind) ?? "payment_failed", deadline: str(p.deadline) },
      };
    case "tenant.lifecycle":
      return {
        ...base,
        template: "tenant_lifecycle",
        audience: "org_admins",
        category: "critical",
        payload: { kind: str(p.kind) ?? "suspended_by_platform", date: str(p.date) },
      };
    case "subscription.invoice_issued":
      return {
        ...base,
        template: "service_invoice",
        audience: "org_admins",
        category: "critical",
        payload: {
          invoiceNumber: str(p.invoiceNumber) ?? "",
          totalPaise: num(p.totalPaise),
          periodLabel: str(p.periodLabel) ?? "",
        },
      };
    case "export.ready": {
      const userId = str(p.requestedByUserId);
      if (!userId || !isUuid(userId)) return null;
      return {
        ...base,
        template: "export_ready",
        audience: "user",
        userId,
        category: "critical",
        payload: {
          exportId: str(p.exportId) ?? "",
          exportToken: str(p.exportToken) ?? "",
          what: str(p.what) ?? "Your export",
          expiresAt: str(p.expiresAt) ?? "",
        },
      };
    }
    case "stock.low":
      return {
        ...base,
        template: "low_stock",
        audience: "org_admins",
        category: "digest",
        payload: { branchId: event.branchId, items: Array.isArray(p.items) ? p.items : [] },
      };
    case "online_payment.refund_needed":
      return {
        ...base,
        template: "online_refund_needed",
        audience: "org_admins",
        category: "critical",
        payload: {
          branchId: event.branchId,
          amountPaise: num(p.amountPaise),
          reason: str(p.reason) ?? "",
        },
      };
    default:
      return null;
  }
}

/** Call at the start of any job route that dispatches outbox events. Safe to call repeatedly. */
export function registerMailConsumers(): void {
  registerOutboxConsumer({
    name: "mail",
    handles: (type) => EVENT_TYPES.has(type),
    handle: async (tx, event) => {
      const job = jobFromEvent(event);
      if (job) await enqueueEmailJob(tx, job);
    },
  });
}

/* ---------- Unsubscribe (Tech_7.6.2) ---------- */

function signingSecret(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) throw new Error("DATA_ENCRYPTION_KEY is missing or too short.");
  return value;
}

export function issueUnsubscribeToken(organizationId: string, email: string): string {
  return signValue(
    { o: organizationId, h: hashEmail(email), c: "digest" },
    signingSecret(),
    UNSUBSCRIBE_PURPOSE,
    UNSUBSCRIBE_TTL_MS,
  );
}

type UnsubscribePayload = { o: string; h: string; c: string };

export function readUnsubscribeToken(token: string | null | undefined): UnsubscribePayload | null {
  const parsed = verifyValue<UnsubscribePayload>(token, signingSecret(), UNSUBSCRIBE_PURPOSE);
  if (!parsed || !isUuid(parsed.o) || !/^[0-9a-f]{64}$/.test(parsed.h) || parsed.c !== "digest") {
    return null;
  }
  return parsed;
}

/** Records the choice behind an emailed link. The link is the proof, so no sign-in is needed. */
export const unsubscribeByToken = defineService(
  "mail.unsubscribeByToken",
  async (token: string): Promise<void> => {
    const payload = readUnsubscribeToken(token);
    if (!payload) throw AppError.notFound("This link has expired or is not valid.");
    await forSystem(async (tx) => {
      await tx
        .insert(emailUnsubscribes)
        .values({ organizationId: payload.o, emailHash: payload.h, category: payload.c })
        .onConflictDoNothing();
    });
  },
  { tenantScoped: false },
);

/* ---------- Sending ---------- */

type Recipient = { email: string; hash: string };

type JobContext = {
  restaurant: string;
  branchName: string;
  tableLabel: string;
  recipients: Recipient[];
  unsubscribed: Set<string>;
};

type JobRow = typeof emailJobs.$inferSelect;

async function loadContext(job: JobRow): Promise<JobContext | null> {
  return withScope({ orgId: job.organizationId, branchIds: "*" }, async (tx) => {
    const [org] = await tx
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, job.organizationId))
      .limit(1);
    if (!org) return null;

    const payload = job.payload as Record<string, unknown>;
    const branchId = str(payload.branchId);
    const tableId = str(payload.tableId);
    let branchName = "";
    let tableLabel = "";
    if (branchId && isUuid(branchId)) {
      const [b] = await tx
        .select({ name: branches.name })
        .from(branches)
        .where(eq(branches.id, branchId))
        .limit(1);
      branchName = b?.name ?? "";
    }
    if (tableId && isUuid(tableId)) {
      const [t] = await tx
        .select({ label: tables.label })
        .from(tables)
        .where(eq(tables.id, tableId))
        .limit(1);
      tableLabel = t?.label ?? "";
    }

    const members =
      job.audience === "user" && job.userId
        ? await tx
            .select({ email: users.email })
            .from(organizationMemberships)
            .innerJoin(users, eq(users.id, organizationMemberships.userId))
            .where(
              and(
                eq(organizationMemberships.organizationId, job.organizationId),
                eq(organizationMemberships.userId, job.userId),
                eq(organizationMemberships.status, "active"),
              ),
            )
        : await tx
            .select({ email: users.email })
            .from(organizationMemberships)
            .innerJoin(users, eq(users.id, organizationMemberships.userId))
            .where(
              and(
                eq(organizationMemberships.organizationId, job.organizationId),
                eq(organizationMemberships.kind, "admin"),
                eq(organizationMemberships.status, "active"),
              ),
            );

    const recipients = [
      ...new Map(members.map((m) => [hashEmail(m.email), m.email])).entries(),
    ].map(([hash, email]) => ({ email, hash }));
    const off = await tx
      .select({ hash: emailUnsubscribes.emailHash })
      .from(emailUnsubscribes)
      .where(
        and(
          eq(emailUnsubscribes.organizationId, job.organizationId),
          eq(emailUnsubscribes.category, "digest"),
        ),
      );
    return {
      restaurant: org.name,
      branchName,
      tableLabel,
      recipients,
      unsubscribed: new Set(off.map((o) => o.hash)),
    };
  });
}

async function buildMessage(job: JobRow, ctx: JobContext, to: Recipient): Promise<EmailMessage> {
  const p = job.payload as Record<string, unknown>;
  const appUrl = serverEnv().APP_URL.replace(/\/$/, "");
  const unsubscribeUrl = `${appUrl}/unsubscribe/${issueUnsubscribeToken(job.organizationId, to.email)}`;
  const dedupeKey = `${job.dedupeKey}:${to.hash}`;
  const outlet = ctx.branchName || "your outlet";
  switch (job.template as EmailTemplateName) {
    case "day_closed":
      return dailyCloseMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        outlet,
        businessDate: str(p.businessDate) ?? "",
        netSalesPaise: num(p.netSalesPaise),
        billedPaise: num(p.totalBilledPaise),
        cashVariancePaise: num(p.cashVariancePaise),
        openTables: num(p.openTables),
        unsubscribeUrl,
        dedupeKey,
      });
    case "day_reopened":
      return dailyCloseMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        outlet,
        businessDate: str(p.businessDate) ?? "",
        netSalesPaise: 0,
        billedPaise: 0,
        cashVariancePaise: 0,
        openTables: 0,
        reopened: true,
        unsubscribeUrl,
        dedupeKey,
      });
    case "stale_session": {
      const opened = Date.parse(str(p.openedAt) ?? "");
      const hours = Number.isFinite(opened)
        ? Math.max(1, Math.round((Date.now() - opened) / 3_600_000))
        : 0;
      return staleSessionMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        outlet,
        table: ctx.tableLabel || "A table",
        openForHours: hours,
        unsubscribeUrl,
        dedupeKey,
      });
    }
    case "subscription_notice":
      return subscriptionNoticeMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        kind: (str(p.kind) ?? "payment_failed") as SubscriptionNoticeKind,
        deadline: str(p.deadline),
        dedupeKey,
      });
    case "tenant_lifecycle":
      return tenantLifecycleMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        kind: (str(p.kind) ?? "suspended_by_platform") as TenantLifecycleKind,
        date: str(p.date),
        dedupeKey,
      });
    case "service_invoice":
      return serviceInvoiceMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        invoiceNumber: str(p.invoiceNumber) ?? "",
        totalPaise: num(p.totalPaise),
        periodLabel: str(p.periodLabel) ?? "",
        dedupeKey,
      });
    case "export_ready":
      return exportReadyMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        what: str(p.what) ?? "Your export",
        url: `${appUrl}/api/exports/${encodeURIComponent(str(p.exportToken) ?? "")}`,
        expiresAt: str(p.expiresAt) ?? "",
        dedupeKey,
      });
    case "low_stock":
      return lowStockMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        outlet,
        items: (Array.isArray(p.items) ? p.items : []) as {
          name: string;
          onHand: string;
          unit: string;
        }[],
        unsubscribeUrl,
        dedupeKey,
      });
    case "online_refund_needed":
      return onlineRefundNeededMessage({
        to: to.email,
        restaurant: ctx.restaurant,
        outlet,
        amountPaise: num(p.amountPaise),
        reason: str(p.reason) ?? "",
        unsubscribeUrl,
        dedupeKey,
      });
    default:
      throw new Error(`Unknown email template ${job.template}`);
  }
}

export function backoffMs(attempts: number): number {
  return Math.min(2 ** attempts * 30_000, 60 * 60 * 1000);
}

async function settle(jobId: string, update: Partial<typeof emailJobs.$inferInsert>): Promise<void> {
  await forSystem((tx) => tx.update(emailJobs).set(update).where(eq(emailJobs.id, jobId)));
}

async function sendJob(job: JobRow): Promise<"sent" | "failed" | "retry" | "skipped"> {
  const ctx = await loadContext(job);
  if (!ctx) {
    await settle(job.id, { status: "skipped", lastError: "Restaurant no longer exists" });
    return "skipped";
  }
  const already = new Set(job.deliveredTo);
  const delivered = [...job.deliveredTo];
  let firstError: string | null = null;
  const wanted = ctx.recipients.filter(
    (r) => !(job.category === "digest" && ctx.unsubscribed.has(r.hash)),
  );

  for (const to of wanted) {
    if (already.has(to.hash)) continue;
    try {
      await deliverEmail(await buildMessage(job, ctx, to));
      delivered.push(to.hash);
    } catch (error) {
      firstError ??= error instanceof Error ? error.message : String(error);
    }
  }

  if (!firstError) {
    const status = wanted.length === 0 ? "skipped" : "sent";
    await settle(job.id, {
      status,
      deliveredTo: delivered,
      sentAt: new Date(),
      lastError: null,
    });
    return status;
  }
  if (job.attempts >= MAX_EMAIL_ATTEMPTS) {
    await settle(job.id, { status: "failed", deliveredTo: delivered, lastError: firstError });
    logger.error("email job gave up", { jobId: job.id, template: job.template });
    return "failed";
  }
  await settle(job.id, {
    status: "queued",
    deliveredTo: delivered,
    lastError: firstError,
    nextAttemptAt: new Date(Date.now() + backoffMs(job.attempts)),
  });
  return "retry";
}

/**
 * Sends due jobs. Claims a batch (marking it `sending` with a timeout) so two workers never take
 * the same job, then sends each and records the result. Safe to call from a cron route.
 */
export const processEmailJobs = defineService(
  "mail.processEmailJobs",
  async (options: { limit?: number } = {}) => {
    const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
    const claimed = await forSystem(async (tx) => {
      const now = new Date();
      const due = await tx
        .select()
        .from(emailJobs)
        .where(
          and(inArray(emailJobs.status, ["queued", "sending"]), lte(emailJobs.nextAttemptAt, now)),
        )
        .orderBy(asc(emailJobs.nextAttemptAt))
        .limit(limit)
        .for("update", { skipLocked: true });
      const ids = due.map((j) => j.id);
      if (ids.length > 0) {
        await tx
          .update(emailJobs)
          .set({
            status: "sending",
            attempts: sql`${emailJobs.attempts} + 1`,
            nextAttemptAt: new Date(now.getTime() + SENDING_TIMEOUT_MS),
          })
          .where(inArray(emailJobs.id, ids));
      }
      return due.map((j) => ({ ...j, attempts: j.attempts + 1 }));
    });

    const result = { claimed: claimed.length, sent: 0, failed: 0, retry: 0, skipped: 0 };
    for (const job of claimed) {
      try {
        result[await sendJob(job)] += 1;
      } catch (error) {
        logger.error("email job crashed", {
          jobId: job.id,
          error: error instanceof Error ? error.message : String(error),
        });
        result.retry += 1;
      }
    }
    return result;
  },
  { tenantScoped: false },
);
