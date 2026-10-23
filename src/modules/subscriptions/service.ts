import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forSystem, withPlatformRole } from "@/lib/db/scope";
import { emitEvent } from "@/lib/outbox";
import { formatInZone } from "@/lib/time";
import { enqueueExport } from "@/modules/exports";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { forTenant, type TenantContext } from "@/modules/access";
import { organizations, branches, organizationMemberships } from "@/modules/tenancy/schema";
import { getServiceInvoice, listServiceInvoices, type ServiceInvoiceView } from "./invoices";
import { usagePeriod } from "./usage";
import { entitlementOverrides, featureFlagOverrides, featureFlags, planPrices, plans, subscriptions, tenantDeletions, usageRecords } from "./schema";
import type {
  BillingCycle,
  FeatureFlagView,
  PlanView,
  SubscriptionStatus,
  SubscriptionView,
  UsageMeter,
} from "./types";

export const DEFAULT_PLANS: Array<{
  name: string;
  slug: string;
  description: string;
  maxOutlets: number;
  maxStaff: number;
  maxMonthlyOrders: number;
  features: string[];
  monthlyPaise: number;
  annualPaise: number;
}> = [
  {
    name: "Starter",
    slug: "starter",
    description: "For single-outlet cafes and restaurants starting with digital orders and kitchen management.",
    maxOutlets: 1,
    maxStaff: 5,
    maxMonthlyOrders: 500,
    features: ["ordering", "kitchen", "billing", "reports"],
    monthlyPaise: 149900,
    annualPaise: 1499000,
  },
  {
    name: "Growth",
    slug: "growth",
    description: "For busy restaurants expanding outlets, needing inventory, detailed reports, and larger teams.",
    maxOutlets: 3,
    maxStaff: 20,
    maxMonthlyOrders: 3000,
    features: ["ordering", "kitchen", "billing", "reports", "multi_outlet", "analytics", "inventory"],
    monthlyPaise: 399900,
    annualPaise: 3999000,
  },
  {
    name: "Enterprise",
    slug: "enterprise",
    description: "For restaurant chains and franchises requiring high capacity, priority support, and multi-branch management.",
    maxOutlets: 10,
    maxStaff: 100,
    maxMonthlyOrders: 50000,
    features: ["ordering", "kitchen", "billing", "reports", "multi_outlet", "analytics", "inventory", "custom_domain", "priority_support"],
    monthlyPaise: 999900,
    annualPaise: 9999000,
  },
];

/**
 * Ensures standard plans and prices exist in the database (Tech_8.2.1).
 */
export async function ensureDefaultPlans(tx: Tx): Promise<void> {
  for (const p of DEFAULT_PLANS) {
    const [existing] = await tx
      .select({ id: plans.id })
      .from(plans)
      .where(eq(plans.slug, p.slug))
      .limit(1);

    let planId = existing?.id;
    if (!planId) {
      const [inserted] = await tx
        .insert(plans)
        .values({
          name: p.name,
          slug: p.slug,
          description: p.description,
          maxOutlets: p.maxOutlets,
          maxStaff: p.maxStaff,
          maxMonthlyOrders: p.maxMonthlyOrders,
          features: p.features,
        })
        .returning({ id: plans.id });
      planId = inserted?.id;
    }

    if (planId) {
      // Upsert plan prices
      await tx
        .insert(planPrices)
        .values({
          planId,
          billingCycle: "monthly",
          pricePaise: p.monthlyPaise,
        })
        .onConflictDoNothing({ target: [planPrices.planId, planPrices.billingCycle] });

      await tx
        .insert(planPrices)
        .values({
          planId,
          billingCycle: "annual",
          pricePaise: p.annualPaise,
        })
        .onConflictDoNothing({ target: [planPrices.planId, planPrices.billingCycle] });
    }
  }
}

/**
 * Lists all active plans with prices (Tech_8.2.3, UX_8.2.1).
 */
export const listPlans = defineService(
  "subscriptions.listPlans",
  async (ctx: TenantContext): Promise<PlanView[]> => {
    return forTenant(ctx, async (tx) => {
      await ensureDefaultPlans(tx);
      const rows = await tx.select().from(plans).where(eq(plans.active, true));
      const prices = await tx.select().from(planPrices).where(eq(planPrices.active, true));

      return rows.map((p) => ({
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        active: p.active,
        maxOutlets: p.maxOutlets,
        maxStaff: p.maxStaff,
        maxMonthlyOrders: p.maxMonthlyOrders,
        features: p.features,
        prices: prices
          .filter((pr) => pr.planId === p.id)
          .map((pr) => ({
            billingCycle: pr.billingCycle as BillingCycle,
            pricePaise: pr.pricePaise,
            currency: pr.currency,
          })),
      }));
    });
  },
);

/**
 * Returns tenant's active subscription, defaulting to a 14-day trial on Starter if none exists.
 */
export const getTenantSubscription = defineService(
  "subscriptions.getTenantSubscription",
  async (ctx: TenantContext): Promise<SubscriptionView> => {
    return forTenant(ctx, async (tx) => {
      await ensureDefaultPlans(tx);

      const [subRow] = await tx
        .select({
          id: subscriptions.id,
          organizationId: subscriptions.organizationId,
          planId: subscriptions.planId,
          status: subscriptions.status,
          billingCycle: subscriptions.billingCycle,
          currentPeriodStart: subscriptions.currentPeriodStart,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          trialEndsAt: subscriptions.trialEndsAt,
          cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
          planName: plans.name,
          planSlug: plans.slug,
          maxOutlets: plans.maxOutlets,
          maxStaff: plans.maxStaff,
          maxMonthlyOrders: plans.maxMonthlyOrders,
          features: plans.features,
        })
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(eq(subscriptions.organizationId, ctx.orgId))
        .limit(1);

      if (subRow) {
        return {
          id: subRow.id,
          organizationId: subRow.organizationId,
          planId: subRow.planId,
          planName: subRow.planName,
          planSlug: subRow.planSlug,
          status: subRow.status as SubscriptionStatus,
          billingCycle: subRow.billingCycle as BillingCycle,
          currentPeriodStart: subRow.currentPeriodStart,
          currentPeriodEnd: subRow.currentPeriodEnd,
          trialEndsAt: subRow.trialEndsAt,
          cancelAtPeriodEnd: subRow.cancelAtPeriodEnd,
          limits: {
            maxOutlets: subRow.maxOutlets,
            maxStaff: subRow.maxStaff,
            maxMonthlyOrders: subRow.maxMonthlyOrders,
          },
          features: subRow.features,
        };
      }

      // Initialize default 14-day free trial on Starter plan
      const [starterPlan] = await tx
        .select()
        .from(plans)
        .where(eq(plans.slug, "starter"))
        .limit(1);

      if (!starterPlan) throw new Error("Default starter plan not found");

      const now = new Date();
      const trialEnd = new Date(now.getTime() + 14 * 24 * 3600 * 1000);

      const [newSub] = await tx
        .insert(subscriptions)
        .values({
          organizationId: ctx.orgId,
          planId: starterPlan.id,
          status: "trial",
          billingCycle: "monthly",
          currentPeriodStart: now,
          currentPeriodEnd: trialEnd,
          trialEndsAt: trialEnd,
        })
        .returning();

      if (!newSub) throw new Error("Failed to initialize trial subscription");

      return {
        id: newSub.id,
        organizationId: newSub.organizationId,
        planId: starterPlan.id,
        planName: starterPlan.name,
        planSlug: starterPlan.slug,
        status: "trial",
        billingCycle: "monthly",
        currentPeriodStart: newSub.currentPeriodStart,
        currentPeriodEnd: newSub.currentPeriodEnd,
        trialEndsAt: newSub.trialEndsAt,
        cancelAtPeriodEnd: false,
        limits: {
          maxOutlets: starterPlan.maxOutlets,
          maxStaff: starterPlan.maxStaff,
          maxMonthlyOrders: starterPlan.maxMonthlyOrders,
        },
        features: starterPlan.features,
      };
    });
  },
);

/**
 * Changes tenant subscription plan (Tech_8.2.1, UX_8.2.1).
 */
export const changeSubscriptionPlan = defineService(
  "subscriptions.changeSubscriptionPlan",
  async (
    ctx: TenantContext,
    input: { planSlug: string; billingCycle: "monthly" | "annual" },
  ): Promise<SubscriptionView> => {
    if (ctx.kind !== "admin") {
      throw AppError.forbidden("Only restaurant Admins can change subscription plans.");
    }

    // Read (and, for a new restaurant, create) the current subscription before opening the
    // transaction below. It runs in its own transaction and seeds the default plans; calling it
    // from inside this one deadlocks on those uncommitted plan rows.
    const currentSub = await getTenantSubscription(ctx);

    // A plan that is overdue, suspended or ended cannot be brought back by picking a plan. Only
    // paying the open invoice (or the platform team) does that.
    if (currentSub.status !== "trial" && currentSub.status !== "active") {
      throw AppError.rule(
        "Your plan needs attention before it can be changed. Pay the open invoice or contact support.",
        { details: { status: currentSub.status } },
      );
    }

    return forTenant(ctx, async (tx) => {
      await ensureDefaultPlans(tx);

      const [targetPlan] = await tx
        .select()
        .from(plans)
        .where(and(eq(plans.slug, input.planSlug), eq(plans.active, true)))
        .limit(1);

      if (!targetPlan) throw AppError.notFound("Plan not found");

      // A restaurant cannot move to a plan it already outgrows. It removes the extras first, so a
      // downgrade never leaves it over a limit it cannot fix (Tech_8.2.2).
      const [outletRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(branches)
        .where(and(eq(branches.organizationId, ctx.orgId), eq(branches.status, "active")));
      const [staffRow] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, ctx.orgId),
            eq(organizationMemberships.status, "active"),
          ),
        );
      if ((outletRow?.n ?? 0) > targetPlan.maxOutlets) {
        throw AppError.rule(
          `You have ${outletRow?.n} outlets and the ${targetPlan.name} plan includes ${targetPlan.maxOutlets}. Remove or archive outlets first.`,
          { details: { metric: "outlets", current: outletRow?.n, limit: targetPlan.maxOutlets } },
        );
      }
      if ((staffRow?.n ?? 0) > targetPlan.maxStaff) {
        throw AppError.rule(
          `You have ${staffRow?.n} team members and the ${targetPlan.name} plan includes ${targetPlan.maxStaff}. Deactivate some first.`,
          { details: { metric: "staff", current: staffRow?.n, limit: targetPlan.maxStaff } },
        );
      }

      const now = new Date();
      const periodDurationDays = input.billingCycle === "annual" ? 365 : 30;
      const periodEnd = new Date(now.getTime() + periodDurationDays * 24 * 3600 * 1000);

      await tx
        .update(subscriptions)
        .set({
          planId: targetPlan.id,
          status: "active",
          billingCycle: input.billingCycle,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, currentSub.id));

      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "subscription.plan_changed",
        entity: { type: "subscription", id: currentSub.id },
        before: { planSlug: currentSub.planSlug, cycle: currentSub.billingCycle },
        after: { planSlug: targetPlan.slug, cycle: input.billingCycle },
        requestId: ctx.requestId ?? null,
      });

      return {
        id: currentSub.id,
        organizationId: ctx.orgId,
        planId: targetPlan.id,
        planName: targetPlan.name,
        planSlug: targetPlan.slug,
        status: "active",
        billingCycle: input.billingCycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        trialEndsAt: currentSub.trialEndsAt,
        cancelAtPeriodEnd: false,
        limits: {
          maxOutlets: targetPlan.maxOutlets,
          maxStaff: targetPlan.maxStaff,
          maxMonthlyOrders: targetPlan.maxMonthlyOrders,
        },
        features: targetPlan.features,
      };
    });
  },
);

/**
 * Checks usage against plan limits + overrides (Tech_8.2.2, Tech_8.5.2, UX_8.2.2).
 * Throws rule_violation if hard limit is reached.
 */
export const checkLimit = defineService(
  "subscriptions.checkLimit",
  async (ctx: TenantContext, metric: "outlets" | "staff" | "monthly_orders"): Promise<void> => {
    return forTenant(ctx, async (tx) => {
      const sub = await getTenantSubscription(ctx);

      // Check for entitlement overrides
      const [override] = await tx
        .select()
        .from(entitlementOverrides)
        .where(
          and(
            eq(entitlementOverrides.organizationId, ctx.orgId),
            eq(entitlementOverrides.featureKey, `max_${metric}`),
            eq(entitlementOverrides.enabled, true),
          ),
        )
        .limit(1);

      let effectiveLimit: number;
      if (metric === "outlets") {
        effectiveLimit = override?.limitValue ?? sub.limits.maxOutlets;
        const [cnt] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(branches)
          .where(and(eq(branches.organizationId, ctx.orgId), eq(branches.status, "active")));

        const current = cnt?.count ?? 0;
        if (current >= effectiveLimit) {
          throw AppError.rule(
            `Your plan includes ${effectiveLimit} outlet${effectiveLimit === 1 ? "" : "s"}. Upgrade to add another.`,
            { details: { metric, current, limit: effectiveLimit } },
          );
        }
      } else if (metric === "staff") {
        effectiveLimit = override?.limitValue ?? sub.limits.maxStaff;
        const [cnt] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, ctx.orgId),
              eq(organizationMemberships.status, "active"),
            ),
          );

        const current = cnt?.count ?? 0;
        if (current >= effectiveLimit) {
          throw AppError.rule(
            `Your plan includes ${effectiveLimit} team member${effectiveLimit === 1 ? "" : "s"}. Upgrade to add another.`,
            { details: { metric, current, limit: effectiveLimit } },
          );
        }
      } else if (metric === "monthly_orders") {
        effectiveLimit = override?.limitValue ?? sub.limits.maxMonthlyOrders;
        const yearMonth = usagePeriod();
        const [usage] = await tx
          .select({ count: usageRecords.count })
          .from(usageRecords)
          .where(
            and(
              eq(usageRecords.organizationId, ctx.orgId),
              eq(usageRecords.metric, "monthly_orders"),
              eq(usageRecords.period, yearMonth),
            ),
          )
          .limit(1);

        const current = usage?.count ?? 0;
        if (current >= effectiveLimit) {
          throw AppError.rule(
            `Your monthly limit of ${effectiveLimit} orders has been reached. Upgrade to keep taking orders.`,
            { details: { metric, current, limit: effectiveLimit } },
          );
        }
      }
    });
  },
);

/**
 * Checks if tenant subscription includes a module (Tech_8.2.2).
 */
export const requireEntitlement = defineService(
  "subscriptions.requireEntitlement",
  async (ctx: TenantContext, featureKey: string): Promise<void> => {
    return forTenant(ctx, async (tx) => {
      const sub = await getTenantSubscription(ctx);

      // Check override first
      const [override] = await tx
        .select()
        .from(entitlementOverrides)
        .where(
          and(
            eq(entitlementOverrides.organizationId, ctx.orgId),
            eq(entitlementOverrides.featureKey, featureKey),
          ),
        )
        .limit(1);

      if (override) {
        if (!override.enabled) {
          throw AppError.rule(`The ${featureKey} module is disabled for your restaurant.`);
        }
        return;
      }

      if (!sub.features.includes(featureKey)) {
        throw AppError.rule(
          `Your current plan does not include the ${featureKey} module. Upgrade your plan to unlock it.`,
          { details: { featureKey } },
        );
      }
    });
  },
);

/**
 * Returns usage progress meters for the restaurant billing dashboard (UX_8.2.1).
 */
export const getUsageMeters = defineService(
  "subscriptions.getUsageMeters",
  async (ctx: TenantContext): Promise<UsageMeter[]> => {
    return forTenant(ctx, async (tx) => {
      const sub = await getTenantSubscription(ctx);

      // Outlets
      const [outletCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(branches)
        .where(and(eq(branches.organizationId, ctx.orgId), eq(branches.status, "active")));
      const outletsCurrent = outletCountRow?.count ?? 0;
      const outletsMax = sub.limits.maxOutlets;

      // Staff
      const [staffCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, ctx.orgId),
            eq(organizationMemberships.status, "active"),
          ),
        );
      const staffCurrent = staffCountRow?.count ?? 0;
      const staffMax = sub.limits.maxStaff;

      // Orders this month
      const yearMonth = usagePeriod();
      const [ordersRow] = await tx
        .select({ count: usageRecords.count })
        .from(usageRecords)
        .where(
          and(
            eq(usageRecords.organizationId, ctx.orgId),
            eq(usageRecords.metric, "monthly_orders"),
            eq(usageRecords.period, yearMonth),
          ),
        )
        .limit(1);
      const ordersCurrent = ordersRow?.count ?? 0;
      const ordersMax = sub.limits.maxMonthlyOrders;

      return [
        {
          metric: "outlets",
          label: "Outlets",
          current: outletsCurrent,
          max: outletsMax,
          unit: "outlets",
          percentage: Math.min(100, Math.round((outletsCurrent / outletsMax) * 100)),
          isNearLimit: outletsCurrent >= outletsMax * 0.8,
          isLimitReached: outletsCurrent >= outletsMax,
        },
        {
          metric: "staff",
          label: "Team Members",
          current: staffCurrent,
          max: staffMax,
          unit: "members",
          percentage: Math.min(100, Math.round((staffCurrent / staffMax) * 100)),
          isNearLimit: staffCurrent >= staffMax * 0.8,
          isLimitReached: staffCurrent >= staffMax,
        },
        {
          metric: "monthly_orders",
          label: "Orders This Month",
          current: ordersCurrent,
          max: ordersMax,
          unit: "orders",
          percentage: Math.min(100, Math.round((ordersCurrent / ordersMax) * 100)),
          isNearLimit: ordersCurrent >= ordersMax * 0.8,
          isLimitReached: ordersCurrent >= ordersMax,
        },
      ];
    });
  },
);

export const DEFAULT_FLAGS: Array<{ key: string; description: string; defaultBool: boolean }> = [
  { key: "customer_phone_verification", description: "Customer OTP challenge at checkout", defaultBool: false },
  { key: "kitchen_station_routing", description: "Multi-counter item ticket split routing", defaultBool: true },
  { key: "online_payments_upi", description: "Direct UPI & Card payments on customer mobile checkout", defaultBool: false },
  { key: "inventory_auto_deduct", description: "Automatic stock deduction upon order confirmation", defaultBool: false },
];

export async function ensureDefaultFlags(tx: Tx): Promise<void> {
  for (const f of DEFAULT_FLAGS) {
    await tx
      .insert(featureFlags)
      .values(f)
      .onConflictDoNothing({ target: featureFlags.key });
  }
}

/**
 * Feature Flags (Tech_8.1.2).
 */
export const getFeatureFlags = defineService(
  "subscriptions.getFeatureFlags",
  async (ctx: TenantContext): Promise<FeatureFlagView[]> => {
    return forTenant(ctx, async (tx) => {
      await ensureDefaultFlags(tx);
      const flags = await tx.select().from(featureFlags);
      const overrides = await tx
        .select()
        .from(featureFlagOverrides)
        .where(eq(featureFlagOverrides.organizationId, ctx.orgId));

      const overrideMap = new Map(overrides.map((o) => [o.flagKey, o.enabled]));

      return flags.map((f) => {
        const hasOverride = overrideMap.has(f.key);
        const effectiveValue = hasOverride ? (overrideMap.get(f.key) as boolean) : f.defaultBool;
        return {
          key: f.key,
          description: f.description,
          defaultBool: f.defaultBool,
          effectiveValue,
          hasOverride,
        };
      });
    });
  },
);

export const evaluateFeatureFlag = defineService(
  "subscriptions.evaluateFeatureFlag",
  async (ctx: TenantContext, flagKey: string): Promise<boolean> => {
    return forTenant(ctx, async (tx) => {
      await ensureDefaultFlags(tx);
      const [override] = await tx
        .select({ enabled: featureFlagOverrides.enabled })
        .from(featureFlagOverrides)
        .where(
          and(
            eq(featureFlagOverrides.organizationId, ctx.orgId),
            eq(featureFlagOverrides.flagKey, flagKey),
          ),
        )
        .limit(1);

      if (override) return override.enabled;

      const [flag] = await tx
        .select({ defaultBool: featureFlags.defaultBool })
        .from(featureFlags)
        .where(eq(featureFlags.key, flagKey))
        .limit(1);

      return flag?.defaultBool ?? false;
    });
  },
);

export const setFeatureFlagOverride = defineService(
  "platform.setFeatureFlagOverride",
  async (
    adminId: string,
    orgId: string,
    flagKey: string,
    enabled: boolean,
  ): Promise<void> => {
    await withPlatformRole({ orgId }, async (tx) => {
      await tx
        .insert(featureFlagOverrides)
        .values({
          organizationId: orgId,
          flagKey,
          enabled,
        })
        .onConflictDoUpdate({
          target: [featureFlagOverrides.organizationId, featureFlagOverrides.flagKey],
          set: { enabled, updatedAt: new Date() },
        });

      await audit(tx, {
        organizationId: orgId,
        actor: { type: "platform", id: adminId },
        action: "feature_flag_override.updated",
        entity: { type: "feature_flag", id: flagKey },
        after: { enabled },
      });
    });
  },
  { tenantScoped: false },
);

/**
 * Super Admin dangerous actions: Suspend & Reactivate with typed confirmation (Tech_8.6.1, UX_8.1.3).
 */
export const suspendTenant = defineService(
  "platform.suspendTenant",
  async (
    adminId: string,
    orgId: string,
    input: { reason: string; confirmedName: string },
  ): Promise<void> => {
    if (!input.reason || input.reason.trim().length < 10) {
      throw AppError.validation("Provide an audit reason of at least 10 characters.");
    }

    await withPlatformRole({ orgId }, async (tx) => {
      const [org] = await tx
        .select({ id: organizations.id, name: organizations.name, status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);

      if (!org) throw AppError.notFound("Restaurant not found");

      if (input.confirmedName.trim().toLowerCase() !== org.name.trim().toLowerCase()) {
        throw AppError.validation(
          `Type the exact restaurant name "${org.name}" to confirm suspension.`,
          { confirmedName: ["Name does not match"] },
        );
      }

      await tx
        .update(organizations)
        .set({ status: "suspended", updatedAt: new Date() })
        .where(eq(organizations.id, orgId));

      await tx
        .update(subscriptions)
        .set({
          status: "suspended",
          suspendedBy: "platform",
          statusChangedAt: new Date(),
          noticeSentFor: "suspended",
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.organizationId, orgId));

      await audit(tx, {
        organizationId: orgId,
        actor: { type: "platform", id: adminId },
        action: "tenant.suspended",
        entity: { type: "organization", id: orgId },
        reason: input.reason,
        before: { status: org.status },
        after: { status: "suspended" },
      });
    });
    // The Owner is told. Sent through the outbox so a mail problem never blocks the action.
    await forSystem((tx) =>
      emitEvent(tx, {
        organizationId: orgId,
        type: "tenant.lifecycle",
        aggregateType: "organization",
        aggregateId: orgId,
        payload: { kind: "suspended_by_platform" },
        dedupeKey: `tenant-suspended:${orgId}:${Date.now()}`,
      }),
    );
  },
  { tenantScoped: false },
);

export const reactivateTenant = defineService(
  "platform.reactivateTenant",
  async (
    adminId: string,
    orgId: string,
    input: { reason: string },
  ): Promise<void> => {
    if (!input.reason || input.reason.trim().length < 10) {
      throw AppError.validation("Provide an audit reason of at least 10 characters.");
    }

    await withPlatformRole({ orgId }, async (tx) => {
      const [org] = await tx
        .select({ id: organizations.id, status: organizations.status })
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .limit(1);

      if (!org) throw AppError.notFound("Restaurant not found");

      await tx
        .update(organizations)
        .set({ status: "active", updatedAt: new Date() })
        .where(eq(organizations.id, orgId));

      await tx
        .update(subscriptions)
        .set({
          status: "active",
          suspendedBy: null,
          statusChangedAt: new Date(),
          noticeSentFor: null,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.organizationId, orgId));

      await audit(tx, {
        organizationId: orgId,
        actor: { type: "platform", id: adminId },
        action: "tenant.reactivated",
        entity: { type: "organization", id: orgId },
        reason: input.reason,
        before: { status: org.status },
        after: { status: "active" },
      });
    });
    await forSystem((tx) =>
      emitEvent(tx, {
        organizationId: orgId,
        type: "tenant.lifecycle",
        aggregateType: "organization",
        aggregateId: orgId,
        payload: { kind: "reactivated_by_platform" },
        dedupeKey: `tenant-reactivated:${orgId}:${Date.now()}`,
      }),
    );
  },
  { tenantScoped: false },
);

/**
 * Tenant Deletion with 30-day Grace Period (Tech_8.6.3, UX_8.6.1).
 */
export const requestTenantDeletion = defineService(
  "subscriptions.requestTenantDeletion",
  async (
    ctx: TenantContext,
    input: { reason: string; confirmedName: string },
  ): Promise<{ scheduledFor: Date }> => {
    if (ctx.kind !== "admin") {
      throw AppError.forbidden("Only the restaurant Owner can request deletion.");
    }

    return forTenant(ctx, async (tx) => {
      const [org] = await tx
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, ctx.orgId))
        .limit(1);

      if (!org) throw AppError.notFound("Restaurant not found");

      if (input.confirmedName.trim().toLowerCase() !== org.name.trim().toLowerCase()) {
        throw AppError.validation(
          `Type the exact restaurant name "${org.name}" to confirm deletion.`,
          { confirmedName: ["Name does not match"] },
        );
      }

      if (!input.reason || input.reason.trim().length < 10) {
        throw AppError.validation("Provide a reason of at least 10 characters.");
      }

      const scheduledFor = new Date(Date.now() + 30 * 24 * 3600 * 1000);

      await tx.insert(tenantDeletions).values({
        organizationId: ctx.orgId,
        requestedByUserId: ctx.userId,
        reason: input.reason,
        scheduledFor,
        status: "pending",
      });

      await tx
        .update(organizations)
        .set({ status: "pending_deletion", updatedAt: new Date() })
        .where(eq(organizations.id, ctx.orgId));
      await emitEvent(tx, {
        organizationId: ctx.orgId,
        type: "tenant.lifecycle",
        aggregateType: "organization",
        aggregateId: ctx.orgId,
        payload: {
          kind: "deletion_requested",
          date: formatInZone(scheduledFor, "Asia/Kolkata", { dateStyle: "medium" }),
        },
        dedupeKey: `tenant-deletion-requested:${ctx.orgId}:${scheduledFor.toISOString()}`,
      });

      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "tenant.deletion_requested",
        entity: { type: "organization", id: ctx.orgId },
        reason: input.reason,
        after: { scheduledFor: scheduledFor.toISOString() },
        requestId: ctx.requestId ?? null,
      });

      return { scheduledFor };
    });
  },
);

export const cancelTenantDeletion = defineService(
  "subscriptions.cancelTenantDeletion",
  async (ctx: TenantContext): Promise<void> => {
    if (ctx.kind !== "admin") {
      throw AppError.forbidden("Only restaurant Admins can cancel deletion.");
    }

    return forTenant(ctx, async (tx) => {
      await tx
        .update(tenantDeletions)
        .set({ status: "cancelled", cancelledAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(tenantDeletions.organizationId, ctx.orgId),
            eq(tenantDeletions.status, "pending"),
          ),
        );

      // Back to what it was before: a restaurant that was suspended stays suspended.
      const [sub] = await tx
        .select({ status: subscriptions.status })
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, ctx.orgId))
        .limit(1);
      await tx
        .update(organizations)
        .set({ status: sub?.status === "suspended" ? "suspended" : "active", updatedAt: new Date() })
        .where(and(eq(organizations.id, ctx.orgId), eq(organizations.status, "pending_deletion")));
      await emitEvent(tx, {
        organizationId: ctx.orgId,
        type: "tenant.lifecycle",
        aggregateType: "organization",
        aggregateId: ctx.orgId,
        payload: { kind: "deletion_cancelled" },
        dedupeKey: `tenant-deletion-cancelled:${ctx.orgId}:${Date.now()}`,
      });

      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "tenant.deletion_cancelled",
        entity: { type: "organization", id: ctx.orgId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/**
 * Asks for a full data export: a zip with JSON and CSV files, built by a job and delivered by an
 * emailed link that works for 24 hours (Tech_8.6.2, UX_8.6.1). Only an Admin can ask.
 */
export const exportTenantData = defineService(
  "subscriptions.exportTenantData",
  async (ctx: TenantContext): Promise<{ exportId: string }> => {
    if (ctx.kind !== "admin") {
      throw AppError.forbidden("Only restaurant Admins can export restaurant data.");
    }
    return enqueueExport(ctx, { kind: "tenant_data", what: "Your full restaurant data export" });
  },
);

/** Kaleva's invoices to this restaurant, newest first. Admins only: it is a billing matter. */
export const listMyInvoices = defineService(
  "subscriptions.listMyInvoices",
  async (ctx: TenantContext): Promise<ServiceInvoiceView[]> => {
    if (ctx.kind !== "admin") throw AppError.forbidden("Only restaurant Admins can see invoices.");
    return forTenant(ctx, (tx) => listServiceInvoices(tx));
  },
);

export const getMyInvoice = defineService(
  "subscriptions.getMyInvoice",
  async (ctx: TenantContext, invoiceId: string): Promise<ServiceInvoiceView> => {
    if (ctx.kind !== "admin") throw AppError.forbidden("Only restaurant Admins can see invoices.");
    const invoice = await forTenant(ctx, (tx) => getServiceInvoice(tx, invoiceId));
    if (!invoice) throw AppError.notFound("Invoice not found.");
    return invoice;
  },
);
