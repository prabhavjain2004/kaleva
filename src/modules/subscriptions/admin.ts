import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z, type ZodType } from "zod";
import { withPlatformRole, withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { allocate } from "@/lib/money";
import { audit } from "@/modules/audit";
import { loadOrganizationAccess, type BranchAccess } from "./access";
import { applyPaymentSuccess, recordRefundRow } from "./payments";
import { addDays, continueFrom, normalisePromoCode } from "./pricing";
import {
  branchEntitlements,
  entitlementEvents,
  mandates,
  planPrices,
  plans,
  promoCodes,
  promoRedemptions,
  subscriptionPaymentLines,
  subscriptionPayments,
} from "./schema";
import { syncSubscriptionSummary } from "./summary";

/**
 * What a Super Admin can do about plans, prices, promo codes and one restaurant's billing (PRD sections 9, 12). Everything is
 * audited, and anything that changes a restaurant or its money needs a written reason of at least 10 characters. Callers
 * (the console actions) have already checked the Super Admin session.
 */

const systemScope = (orgId: string) => ({ orgId, branchIds: "*" as const, system: true });

function parse<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const fields: Record<string, string[]> = {};
  for (const issue of parsed.error.issues) (fields[issue.path.join(".") || "_"] ??= []).push(issue.message);
  throw AppError.validation("Check the highlighted fields and try again.", fields);
}

const reasonSchema = z.string().trim().min(10, "Write a reason of at least 10 characters.").max(500);

const optionalDate = z
  .unknown()
  .optional()
  .transform((v, ctx) => {
    if (v === null || v === undefined || v === "") return null;
    const d = v instanceof Date ? v : new Date(String(v));
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date." });
      return z.NEVER;
    }
    return d;
  });

const optionalInt = (min: number, max: number) =>
  z
    .unknown()
    .optional()
    .transform((v, ctx) => {
      if (v === null || v === undefined || v === "") return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message: `Enter a whole number from ${min} to ${max}.` });
        return z.NEVER;
      }
      return n;
    });

/* ---------- Catalogue ---------- */

export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  kind: "core" | "addon";
  active: boolean;
  sellable: boolean;
  sortOrder: number;
  prices: { id: string; durationDays: number; pricePaise: number; active: boolean }[];
};

export const listCatalog = defineService(
  "platform.listCatalog",
  async (): Promise<CatalogProduct[]> =>
    withPlatformRole({}, async (tx) => {
      const rows = await tx.select().from(plans).orderBy(desc(plans.active), asc(plans.sortOrder), asc(plans.name));
      const priceRows = await tx.select().from(planPrices).orderBy(asc(planPrices.durationDays));
      return rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        description: p.description,
        kind: p.kind === "addon" ? "addon" : "core",
        active: p.active,
        sellable: p.sellable,
        sortOrder: p.sortOrder,
        prices: priceRows
          .filter((r) => r.planId === p.id)
          .map((r) => ({ id: r.id, durationDays: r.durationDays, pricePaise: r.pricePaise, active: r.active })),
      }));
    }),
  { tenantScoped: false },
);

const productSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,40}$/, "Use 2 to 40 letters, numbers or dashes.")
    .optional(),
  name: z.string().trim().min(2, "Enter a name.").max(60),
  description: z.string().trim().max(400).optional(),
  kind: z.enum(["core", "addon"]).optional(),
  active: z.boolean(),
  sellable: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
  reason: reasonSchema,
});

/** Creates or edits a product. Its key (slug) and kind are fixed once created. Only one core product can be active. */
export const saveProduct = defineService(
  "platform.saveProduct",
  async (adminId: string, raw: unknown): Promise<{ id: string }> => {
    const input = parse(productSchema, raw);
    return withPlatformRole({}, async (tx) => {
      if (input.id) {
        const [before] = await tx.select().from(plans).where(eq(plans.id, input.id)).for("update");
        if (!before) throw AppError.notFound("We could not find that product.");
        if (before.kind === "core" && input.active) {
          const [other] = await tx
            .select({ id: plans.id })
            .from(plans)
            .where(and(eq(plans.kind, "core"), eq(plans.active, true), ne(plans.id, before.id)))
            .limit(1);
          if (other) throw AppError.rule("Only one core product can be active. Switch the other one off first.");
        }
        if (before.kind === "core" && !input.active) {
          const [other] = await tx
            .select({ id: plans.id })
            .from(plans)
            .where(and(eq(plans.kind, "core"), eq(plans.active, true), ne(plans.id, before.id)))
            .limit(1);
          if (!other) throw AppError.rule("There must be one active core product.");
        }
        await tx
          .update(plans)
          .set({
            name: input.name,
            description: input.description ?? null,
            active: input.active,
            sellable: input.sellable,
            sortOrder: input.sortOrder,
            updatedAt: new Date(),
          })
          .where(eq(plans.id, before.id));
        await audit(tx, {
          organizationId: null,
          actor: { type: "platform", id: adminId },
          action: "catalog.product_saved",
          entity: { type: "product", id: before.id },
          reason: input.reason,
          before: { name: before.name, active: before.active, sellable: before.sellable, description: before.description },
          after: { name: input.name, active: input.active, sellable: input.sellable, description: input.description ?? null },
        });
        return { id: before.id };
      }
      if (!input.slug || !input.kind) throw AppError.validation("Choose a key and a kind for a new product.");
      if (input.kind === "core") {
        throw AppError.rule("Kaleva has one core product. Edit it instead of adding another.");
      }
      const [dup] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, input.slug)).limit(1);
      if (dup) throw AppError.validation("That key is already used.", { slug: ["That key is already used."] });
      const [row] = await tx
        .insert(plans)
        .values({
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
          kind: input.kind,
          active: input.active,
          sellable: input.sellable,
          sortOrder: input.sortOrder,
        })
        .returning({ id: plans.id });
      if (!row) throw new Error("Product insert returned no row");
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "catalog.product_saved",
        entity: { type: "product", id: row.id },
        reason: input.reason,
        after: { slug: input.slug, name: input.name, kind: input.kind },
      });
      return { id: row.id };
    });
  },
  { tenantScoped: false },
);

const priceSchema = z.object({
  productId: z.string().uuid(),
  durationDays: z.coerce.number().int().min(1, "At least 1 day.").max(3660, "At most 3660 days."),
  /** Rupees as typed, converted to paise by the caller. Paise here. */
  pricePaise: z.coerce.number().int().min(0, "Enter a price.").max(100_000_000),
  active: z.boolean(),
  reason: reasonSchema,
});

/**
 * Sets the price of one product for one duration, per outlet, with no GST added. A new price applies to payments started after it
 * is saved. A payment already started keeps the price it was quoted, and an AutoPay mandate keeps the cap it was approved at.
 */
export const savePrice = defineService(
  "platform.savePrice",
  async (adminId: string, raw: unknown): Promise<void> => {
    const input = parse(priceSchema, raw);
    await withPlatformRole({}, async (tx) => {
      const [product] = await tx.select({ id: plans.id, name: plans.name }).from(plans).where(eq(plans.id, input.productId)).limit(1);
      if (!product) throw AppError.notFound("We could not find that product.");
      const [before] = await tx
        .select()
        .from(planPrices)
        .where(and(eq(planPrices.planId, input.productId), eq(planPrices.durationDays, input.durationDays)))
        .limit(1);
      await tx
        .insert(planPrices)
        .values({
          planId: input.productId,
          durationDays: input.durationDays,
          pricePaise: input.pricePaise,
          active: input.active,
        })
        .onConflictDoUpdate({
          target: [planPrices.planId, planPrices.durationDays],
          set: { pricePaise: input.pricePaise, active: input.active, updatedAt: new Date() },
        });
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "catalog.price_saved",
        entity: { type: "product", id: input.productId },
        reason: input.reason,
        before: before ? { durationDays: before.durationDays, pricePaise: before.pricePaise, active: before.active } : null,
        after: { product: product.name, durationDays: input.durationDays, pricePaise: input.pricePaise, active: input.active },
      });
    });
  },
  { tenantScoped: false },
);

/* ---------- Promo codes ---------- */

export type PromoView = {
  id: string;
  code: string;
  description: string | null;
  discountType: "percent" | "amount";
  percentBp: number | null;
  amountPaise: number | null;
  productSlugs: string[];
  firstPaymentOnly: boolean;
  validFrom: Date | null;
  validUntil: Date | null;
  maxRedemptions: number | null;
  perOrgLimit: number;
  active: boolean;
  redemptions: number;
};

export const listPromos = defineService(
  "platform.listPromos",
  async (): Promise<PromoView[]> =>
    withPlatformRole({}, async (tx) => {
      const rows = await tx.select().from(promoCodes).orderBy(desc(promoCodes.createdAt));
      const counts = await tx
        .select({ id: promoRedemptions.promoCodeId, n: sql<number>`count(*)::int` })
        .from(promoRedemptions)
        .groupBy(promoRedemptions.promoCodeId);
      const byId = new Map(counts.map((c) => [c.id, c.n]));
      return rows.map((r) => ({
        id: r.id,
        code: r.code,
        description: r.description,
        discountType: r.discountType === "amount" ? "amount" : "percent",
        percentBp: r.percentBp,
        amountPaise: r.amountPaise,
        productSlugs: r.productSlugs,
        firstPaymentOnly: r.firstPaymentOnly,
        validFrom: r.validFrom,
        validUntil: r.validUntil,
        maxRedemptions: r.maxRedemptions,
        perOrgLimit: r.perOrgLimit,
        active: r.active,
        redemptions: byId.get(r.id) ?? 0,
      }));
    }),
  { tenantScoped: false },
);

export const promoSchema = z
  .object({
    id: z.string().uuid().optional(),
    code: z
      .string()
      .transform(normalisePromoCode)
      .pipe(z.string().regex(/^[A-Z0-9_-]{3,24}$/, "Use 3 to 24 letters, numbers, dashes or underscores.")),
    description: z.string().trim().max(200).optional(),
    discountType: z.enum(["percent", "amount"]),
    /** Whole percent as typed (20 means 20%). */
    percent: optionalInt(1, 100),
    amountPaise: optionalInt(1, 100_000_000),
    productSlugs: z.array(z.string().trim().toLowerCase().min(1).max(40)).max(20).default([]),
    firstPaymentOnly: z.boolean(),
    validFrom: optionalDate,
    validUntil: optionalDate,
    maxRedemptions: optionalInt(1, 1_000_000),
    perOrgLimit: z.coerce.number().int().min(1).max(100).default(1),
    active: z.boolean(),
    reason: reasonSchema,
  })
  .superRefine((v, ctx) => {
    if (v.discountType === "percent" && v.percent === null) {
      ctx.addIssue({ code: "custom", path: ["percent"], message: "Enter a percentage from 1 to 100." });
    }
    if (v.discountType === "amount" && v.amountPaise === null) {
      ctx.addIssue({ code: "custom", path: ["amountPaise"], message: "Enter an amount." });
    }
    if (v.validFrom && v.validUntil && v.validUntil <= v.validFrom) {
      ctx.addIssue({ code: "custom", path: ["validUntil"], message: "The end must be after the start." });
    }
  });

export const savePromo = defineService(
  "platform.savePromo",
  async (adminId: string, raw: unknown): Promise<{ id: string }> => {
    const input = parse(promoSchema, raw);
    return withPlatformRole({}, async (tx) => {
      const values = {
        code: input.code,
        description: input.description ?? null,
        discountType: input.discountType,
        percentBp: input.discountType === "percent" ? (input.percent ?? 0) * 100 : null,
        amountPaise: input.discountType === "amount" ? input.amountPaise : null,
        productSlugs: [...new Set(input.productSlugs)],
        firstPaymentOnly: input.firstPaymentOnly,
        validFrom: input.validFrom,
        validUntil: input.validUntil,
        maxRedemptions: input.maxRedemptions,
        perOrgLimit: input.perOrgLimit,
        active: input.active,
      };
      let id: string;
      if (input.id) {
        const [before] = await tx.select().from(promoCodes).where(eq(promoCodes.id, input.id)).for("update");
        if (!before) throw AppError.notFound("We could not find that promo code.");
        await tx.update(promoCodes).set({ ...values, updatedAt: new Date() }).where(eq(promoCodes.id, before.id));
        id = before.id;
      } else {
        const [dup] = await tx.select({ id: promoCodes.id }).from(promoCodes).where(eq(promoCodes.code, input.code)).limit(1);
        if (dup) throw AppError.validation("That code already exists.", { code: ["That code already exists."] });
        const [row] = await tx.insert(promoCodes).values(values).returning({ id: promoCodes.id });
        if (!row) throw new Error("Promo insert returned no row");
        id = row.id;
      }
      await audit(tx, {
        organizationId: null,
        actor: { type: "platform", id: adminId },
        action: "promo.saved",
        entity: { type: "promo_code", id },
        reason: input.reason,
        after: values,
      });
      return { id };
    });
  },
  { tenantScoped: false },
);

/* ---------- One restaurant's billing ---------- */

export type OrganizationBilling = {
  outlets: BranchAccess[];
  payments: {
    id: string;
    method: string;
    status: string;
    totalPaise: number;
    refundedPaise: number;
    promoCode: string | null;
    createdAt: Date;
    paidAt: Date | null;
    note: string | null;
  }[];
  events: { at: Date; productSlug: string; type: string; detail: string | null }[];
  mandate: { status: string; maxAmountPaise: number; lastFailureReason: string | null } | null;
};

export const getOrganizationBilling = defineService(
  "platform.getOrganizationBilling",
  async (organizationId: string): Promise<OrganizationBilling> =>
    withScope(systemScope(organizationId), async (tx) => {
      const { outlets } = await loadOrganizationAccess(tx, organizationId);
      const pays = await tx
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.organizationId, organizationId))
        .orderBy(desc(subscriptionPayments.createdAt))
        .limit(15);
      const evs = await tx
        .select()
        .from(entitlementEvents)
        .where(eq(entitlementEvents.organizationId, organizationId))
        .orderBy(desc(entitlementEvents.createdAt))
        .limit(15);
      const [m] = await tx
        .select()
        .from(mandates)
        .where(and(eq(mandates.organizationId, organizationId), inArray(mandates.status, ["pending", "active", "paused"])))
        .limit(1);
      return {
        outlets,
        payments: pays.map((p) => ({
          id: p.id,
          method: p.method,
          status: p.status,
          totalPaise: p.totalPaise,
          refundedPaise: p.refundedPaise,
          promoCode: p.promoCode,
          createdAt: p.createdAt,
          paidAt: p.paidAt,
          note: p.note,
        })),
        events: evs.map((e) => ({ at: e.createdAt, productSlug: e.productSlug, type: e.type, detail: e.detail })),
        mandate: m ? { status: m.status, maxAmountPaise: m.maxAmountPaise, lastFailureReason: m.lastFailureReason } : null,
      };
    }),
  { tenantScoped: false },
);

const offlinePaymentSchema = z.object({
  lines: z
    .array(
      z.object({
        branchId: z.string().uuid(),
        productSlug: z.string().trim().min(1).max(60),
        days: z.coerce.number().int().min(1).max(3660),
      }),
    )
    .min(1, "Choose at least one outlet and product.")
    .max(100),
  amountPaise: z.coerce.number().int().min(0).max(100_000_000),
  reference: z.string().trim().min(3, "Enter the bank or UPI reference.").max(120),
  reason: reasonSchema,
});

/**
 * Records a payment the restaurant made to Kaleva outside the app, for example a bank transfer, and gives the time paid for.
 * It goes through the same one-time apply as an online payment. The reference makes it safe to submit twice: the same
 * reference for the same restaurant is recorded once.
 */
export const recordOfflinePayment = defineService(
  "platform.recordOfflinePayment",
  async (adminId: string, organizationId: string, raw: unknown): Promise<{ paymentId: string; duplicate: boolean }> => {
    const input = parse(offlinePaymentSchema, raw);
    return withScope(systemScope(organizationId), async (tx) => {
      const key = `manual:${input.reference}`.slice(0, 80);
      const [existing] = await tx
        .select({ id: subscriptionPayments.id })
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.organizationId, organizationId), eq(subscriptionPayments.idempotencyKey, key)))
        .limit(1);
      if (existing) return { paymentId: existing.id, duplicate: true };

      const { outlets, products } = await loadOrganizationAccess(tx, organizationId);
      const resolved = input.lines.map((l) => {
        const outlet = outlets.find((o) => o.branchId === l.branchId);
        if (!outlet) throw AppError.notFound("One of those outlets does not belong to this restaurant.");
        const product = products.find((p) => p.slug === l.productSlug);
        if (!product) throw AppError.validation("One of those products does not exist.");
        return { outlet, product, days: l.days };
      });
      const amounts = allocate(input.amountPaise, resolved.map((r) => r.days));
      const [payment] = await tx
        .insert(subscriptionPayments)
        .values({
          organizationId,
          provider: "manual",
          method: "manual",
          status: "pending",
          idempotencyKey: key,
          listTotalPaise: input.amountPaise,
          discountPaise: 0,
          totalPaise: input.amountPaise,
          providerPaymentId: null,
          note: `${input.reference}. ${input.reason}`,
        })
        .returning();
      if (!payment) throw new Error("Payment insert returned no row");
      await tx.insert(subscriptionPaymentLines).values(
        resolved.map((r, i) => ({
          organizationId,
          paymentId: payment.id,
          branchId: r.outlet.branchId,
          productId: r.product.id,
          productSlug: r.product.slug,
          productName: r.product.name,
          branchName: r.outlet.branchName,
          days: r.days,
          listPricePaise: amounts[i] ?? 0,
          discountPaise: 0,
          amountPaise: amounts[i] ?? 0,
        })),
      );
      await applyPaymentSuccess(tx, payment.id, {
        organizationId,
        providerPaymentId: null,
        amountPaise: input.amountPaise,
        actor: { type: "platform", id: adminId },
      });
      return { paymentId: payment.id, duplicate: false };
    });
  },
  { tenantScoped: false },
);

const grantSchema = z.object({
  /** Leave out to give every outlet the days. */
  branchId: z.string().uuid().optional(),
  productSlug: z.string().trim().min(1).max(60),
  days: z.coerce.number().int().min(1, "At least 1 day.").max(365, "At most 365 days."),
  reason: reasonSchema,
});

/** Adds free days to a product at one or all outlets of a restaurant. Counted from the later of now and the current end. */
export const grantEntitlementDays = defineService(
  "platform.grantEntitlementDays",
  async (adminId: string, organizationId: string, raw: unknown): Promise<{ outlets: number }> => {
    const input = parse(grantSchema, raw);
    return withScope(systemScope(organizationId), async (tx) => {
      const { outlets, products } = await loadOrganizationAccess(tx, organizationId);
      const product = products.find((p) => p.slug === input.productSlug);
      if (!product) throw AppError.validation("That product does not exist.");
      const targets = input.branchId ? outlets.filter((o) => o.branchId === input.branchId) : outlets;
      if (targets.length === 0) throw AppError.notFound("We could not find that outlet.");
      const now = new Date();
      for (const o of targets) {
        await tx
          .insert(branchEntitlements)
          .values({ organizationId, branchId: o.branchId, productId: product.id, source: "granted" })
          .onConflictDoNothing();
        const [ent] = await tx
          .select()
          .from(branchEntitlements)
          .where(and(eq(branchEntitlements.branchId, o.branchId), eq(branchEntitlements.productId, product.id)))
          .for("update");
        if (!ent) continue;
        const end = addDays(continueFrom(now, ent.paidThrough, ent.trialEndsAt), input.days);
        await tx
          .update(branchEntitlements)
          .set({ paidThrough: end, source: "granted", cancelledAt: null, updatedAt: now })
          .where(eq(branchEntitlements.id, ent.id));
        await tx.insert(entitlementEvents).values({
          organizationId,
          branchId: o.branchId,
          productSlug: product.slug,
          type: "granted",
          detail: `${input.days} free days, paid through ${end.toISOString()}`,
          actorType: "platform",
        });
      }
      await audit(tx, {
        organizationId,
        actor: { type: "platform", id: adminId },
        action: "entitlement.granted",
        entity: { type: "product", id: product.id },
        reason: input.reason,
        after: { product: product.slug, days: input.days, outlets: targets.length },
      });
      await syncSubscriptionSummary(tx, organizationId, now);
      return { outlets: targets.length };
    });
  },
  { tenantScoped: false },
);

export const MAX_TRIAL_EXTENSION_DAYS = 60;

const trialSchema = z.object({
  days: z.coerce.number().int().min(1).max(MAX_TRIAL_EXTENSION_DAYS),
  reason: reasonSchema,
});

/** Gives a restaurant that is still on a trial more days, on every outlet and product still in trial. A paid or ended plan is never touched. */
export const extendOrganizationTrial = defineService(
  "platform.extendTrial",
  async (adminId: string, organizationId: string, raw: unknown): Promise<{ trialEndsAt: Date }> => {
    const input = parse(trialSchema, raw);
    return withScope(systemScope(organizationId), async (tx) => {
      const now = new Date();
      const { outlets } = await loadOrganizationAccess(tx, organizationId, "*", now);
      const trialing = outlets.filter((o) => o.core?.state === "trial");
      if (trialing.length === 0) {
        throw AppError.rule("Only a restaurant that is still on trial can have its trial extended.");
      }
      let latest = now;
      for (const o of trialing) {
        const rows = await tx
          .select()
          .from(branchEntitlements)
          .where(and(eq(branchEntitlements.branchId, o.branchId), sql`${branchEntitlements.trialEndsAt} is not null`))
          .for("update");
        for (const ent of rows) {
          const base = ent.trialEndsAt && ent.trialEndsAt > now ? ent.trialEndsAt : now;
          const end = addDays(base, input.days);
          if (end > latest) latest = end;
          await tx.update(branchEntitlements).set({ trialEndsAt: end, updatedAt: now }).where(eq(branchEntitlements.id, ent.id));
        }
        await tx.insert(entitlementEvents).values({
          organizationId,
          branchId: o.branchId,
          productSlug: o.core?.slug ?? "core",
          type: "trial_extended",
          detail: `${input.days} more days`,
          actorType: "platform",
        });
      }
      await audit(tx, {
        organizationId,
        actor: { type: "platform", id: adminId },
        action: "entitlement.trial_extended",
        entity: { type: "organization", id: organizationId },
        reason: input.reason,
        after: { days: input.days, trialEndsAt: latest.toISOString() },
      });
      await syncSubscriptionSummary(tx, organizationId, now);
      return { trialEndsAt: latest };
    });
  },
  { tenantScoped: false },
);

const refundSchema = z.object({
  amountPaise: z.coerce.number().int().min(1, "Enter an amount above zero."),
  revokeAccess: z.boolean().default(false),
  reason: reasonSchema,
});

/** Records a refund of a subscription payment. It can also take back the days the payment gave, never below now. */
export const refundSubscriptionPayment = defineService(
  "platform.refundSubscriptionPayment",
  async (adminId: string, organizationId: string, paymentId: string, raw: unknown): Promise<void> => {
    const input = parse(refundSchema, raw);
    await withScope(systemScope(organizationId), async (tx) => {
      const [pay] = await tx
        .select()
        .from(subscriptionPayments)
        .where(and(eq(subscriptionPayments.id, paymentId), eq(subscriptionPayments.organizationId, organizationId)))
        .for("update");
      if (!pay) throw AppError.notFound("We could not find that payment.");
      if (!pay.appliedAt) throw AppError.rule("Only a payment that was received can be refunded.");
      await recordRefundRow(tx, pay, {
        amountPaise: input.amountPaise,
        reason: input.reason,
        providerRefundId: `manual-${randomUUID()}`,
        actor: { type: "platform", id: adminId },
        revokeAccess: input.revokeAccess,
      });
    });
  },
  { tenantScoped: false },
);
