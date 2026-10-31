import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withPlatformRole } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { parseInput } from "./validate";
import { organizations } from "@/modules/tenancy/schema";
import {
  ensureDefaultPlans,
  plans,
  planPrices,
  subscriptions,
  usagePeriod,
} from "@/modules/subscriptions";

/**
 * What the Super Admin console shows about the business as a whole and about each restaurant. Everything here comes from
 * tables the platform role may read across restaurants (organisations, subscriptions, usage counts, invoices, the
 * platform's own audit trail). A restaurant's private data, such as its orders, menu and guests, is never read here: that
 * stays behind a time-limited support grant.
 */

const toDate = (value: unknown): Date | null => (value ? new Date(String(value)) : null);

export type AttentionRow = {
  id: string;
  name: string;
  /** Why it is listed, in words. */
  detail: string;
  at: Date | null;
};

export type ActivityRow = {
  id: string;
  at: Date;
  action: string;
  actorName: string | null;
  organizationId: string | null;
  organizationName: string | null;
  entityType: string;
  reason: string | null;
};

export type PlatformOverview = {
  restaurants: {
    total: number;
    active: number;
    suspended: number;
    pendingDeletion: number;
    newThisWeek: number;
    newThisMonth: number;
  };
  /** Subscriptions grouped by state. */
  subscriptionsByStatus: { status: string; count: number }[];
  /** Restaurants on each plan, counting only those still using the product. */
  restaurantsByPlan: { name: string; count: number }[];
  /** Monthly recurring revenue from paying subscriptions, annual plans spread over twelve months. Paise. */
  mrrPaise: number;
  ordersThisMonth: number;
  openSupportGrants: number;
  trialsEndingSoon: AttentionRow[];
  needsPayment: AttentionRow[];
  recentActivity: ActivityRow[];
};

const SUBSCRIPTION_WORDS: Record<string, string> = {
  trial: "On trial",
  active: "Paying",
  past_due: "Payment overdue",
  grace: "In grace period",
  suspended: "Suspended",
  cancelled: "Cancelled",
  expired: "Trial ended",
};

export function subscriptionWord(status: string): string {
  return SUBSCRIPTION_WORDS[status] ?? status;
}

/** The activity rows the Super Admin may see: what platform administrators did, with the restaurant's name when there was one. */
async function activityRows(
  tx: Parameters<Parameters<typeof withPlatformRole>[1]>[0],
  options: { limit: number; action?: string; organizationId?: string },
): Promise<ActivityRow[]> {
  const result = await tx.execute(sql`
    select a.id, a.occurred_at, a.action, a.entity_type, a.reason, a.organization_id,
           o.name as organization_name, p.name as actor_name
    from audit_logs a
    left join organizations o on o.id = a.organization_id
    left join platform_admins p on p.id::text = a.actor_id
    where a.actor_type = 'platform'
      ${options.action ? sql`and a.action = ${options.action}` : sql``}
      ${options.organizationId ? sql`and a.organization_id = ${options.organizationId}` : sql``}
    order by a.occurred_at desc
    limit ${options.limit}`);
  return (result.rows as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    at: new Date(String(r.occurred_at)),
    action: String(r.action),
    actorName: (r.actor_name as string | null) ?? null,
    organizationId: (r.organization_id as string | null) ?? null,
    organizationName: (r.organization_name as string | null) ?? null,
    entityType: String(r.entity_type),
    reason: (r.reason as string | null) ?? null,
  }));
}

export const getPlatformOverview = defineService(
  "platform.getPlatformOverview",
  async (): Promise<PlatformOverview> =>
    withPlatformRole({}, async (tx) => {
      const period = usagePeriod();
      const [counts, byStatus, byPlan, mrr, orders, grants, trials, overdue, recent] =
        await Promise.all([
          tx.execute(sql`select
          (count(*) filter (where status <> 'deleted'))::int as total,
          (count(*) filter (where status = 'active'))::int as active,
          (count(*) filter (where status = 'suspended'))::int as suspended,
          (count(*) filter (where status = 'pending_deletion'))::int as pending,
          (count(*) filter (where status <> 'deleted' and created_at > now() - interval '7 days'))::int as new_week,
          (count(*) filter (where status <> 'deleted' and created_at > now() - interval '30 days'))::int as new_month
          from organizations`),
          tx.execute(
            sql`select status, count(*)::int as count from subscriptions group by status order by count desc`,
          ),
          tx.execute(sql`select p.name, count(*)::int as count
          from subscriptions s join plans p on p.id = s.plan_id
          where s.status in ('trial', 'active', 'past_due', 'grace')
          group by p.name order by count desc`),
          tx.execute(sql`select coalesce(sum(case when s.billing_cycle = 'annual' then pp.price_paise / 12 else pp.price_paise end), 0)::bigint as mrr
          from subscriptions s
          join plan_prices pp on pp.plan_id = s.plan_id and pp.billing_cycle = s.billing_cycle
          where s.status = 'active'`),
          tx.execute(sql`select coalesce(sum(count), 0)::int as total from usage_records
          where metric = 'monthly_orders' and period = ${period}`),
          tx.execute(sql`select count(*)::int as total from support_access_grants
          where revoked_at is null and expires_at > now()`),
          tx.execute(sql`select o.id, o.name, s.trial_ends_at as at
          from subscriptions s join organizations o on o.id = s.organization_id
          where s.status = 'trial' and s.trial_ends_at between now() and now() + interval '7 days'
          order by s.trial_ends_at limit 8`),
          tx.execute(sql`select o.id, o.name, s.status, s.status_changed_at as at
          from subscriptions s join organizations o on o.id = s.organization_id
          where s.status in ('past_due', 'grace') order by s.status_changed_at limit 8`),
          activityRows(tx, { limit: 8 }),
        ]);
      const c = counts.rows[0] as Record<string, number>;
      return {
        restaurants: {
          total: c.total ?? 0,
          active: c.active ?? 0,
          suspended: c.suspended ?? 0,
          pendingDeletion: c.pending ?? 0,
          newThisWeek: c.new_week ?? 0,
          newThisMonth: c.new_month ?? 0,
        },
        subscriptionsByStatus: (byStatus.rows as { status: string; count: number }[]).map((r) => ({
          status: r.status,
          count: r.count,
        })),
        restaurantsByPlan: (byPlan.rows as { name: string; count: number }[]).map((r) => ({
          name: r.name,
          count: r.count,
        })),
        mrrPaise: Number((mrr.rows[0] as { mrr: string | number }).mrr ?? 0),
        ordersThisMonth: Number((orders.rows[0] as { total: number }).total ?? 0),
        openSupportGrants: Number((grants.rows[0] as { total: number }).total ?? 0),
        trialsEndingSoon: (trials.rows as { id: string; name: string; at: string }[]).map((r) => ({
          id: r.id,
          name: r.name,
          detail: "Trial ends",
          at: toDate(r.at),
        })),
        needsPayment: (
          overdue.rows as { id: string; name: string; status: string; at: string }[]
        ).map((r) => ({
          id: r.id,
          name: r.name,
          detail: subscriptionWord(r.status),
          at: toDate(r.at),
        })),
        recentActivity: recent,
      };
    }),
  { tenantScoped: false },
);

export type RestaurantRow = {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  planName: string | null;
  subscriptionStatus: string | null;
  trialEndsAt: Date | null;
  periodEnd: Date | null;
  ordersThisMonth: number;
  /** The plan's monthly order allowance, or null when there is no plan. */
  orderLimit: number | null;
};

export const restaurantFilterSchema = z.object({
  q: z.string().trim().max(100).default(""),
});

const LIST_LIMIT = 500;

/** Every restaurant with its plan, subscription state and this month's order count. Names are searched in SQL, the rest filtered by the caller. */
export const listRestaurants = defineService(
  "platform.listRestaurants",
  async (raw: { q?: string } = {}): Promise<RestaurantRow[]> => {
    const { q } = parseInput(restaurantFilterSchema, raw);
    // Typed % and _ must match themselves, not act as wildcards.
    const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
    return withPlatformRole({}, async (tx) => {
      const result = await tx.execute(sql`
        select o.id, o.name, o.status, o.created_at,
               p.name as plan_name, s.status as sub_status, s.trial_ends_at, s.current_period_end,
               coalesce(u.count, 0)::int as orders, p.max_monthly_orders as order_limit
        from organizations o
        left join subscriptions s on s.organization_id = o.id
        left join plans p on p.id = s.plan_id
        left join usage_records u on u.organization_id = o.id and u.metric = 'monthly_orders' and u.period = ${usagePeriod()}
        where o.status <> 'deleted' and o.name ilike ${pattern}
        order by o.created_at desc
        limit ${LIST_LIMIT}`);
      return (result.rows as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        name: String(r.name),
        status: String(r.status),
        createdAt: new Date(String(r.created_at)),
        planName: (r.plan_name as string | null) ?? null,
        subscriptionStatus: (r.sub_status as string | null) ?? null,
        trialEndsAt: toDate(r.trial_ends_at),
        periodEnd: toDate(r.current_period_end),
        ordersThisMonth: Number(r.orders ?? 0),
        orderLimit:
          r.order_limit === null || r.order_limit === undefined ? null : Number(r.order_limit),
      }));
    });
  },
  { tenantScoped: false },
);

export type RestaurantProfile = {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  venueType: string | null;
  serviceStyle: string | null;
  subscription: {
    planSlug: string;
    planName: string;
    status: string;
    billingCycle: string;
    currentPeriodEnd: Date;
    trialEndsAt: Date | null;
    cancelAtPeriodEnd: boolean;
    suspendedBy: string | null;
  } | null;
  limits: { maxOutlets: number; maxStaff: number; maxMonthlyOrders: number } | null;
  usage: { outlets: number; staff: number; monthlyOrders: number };
  overrides: { feature: string; limit: number | null; enabled: boolean }[];
  flagOverrides: { flag: string; enabled: boolean }[];
  invoices: {
    number: string;
    amountPaise: number;
    status: string;
    description: string;
    paidAt: Date | null;
  }[];
  activity: ActivityRow[];
};

export const getRestaurantProfile = defineService(
  "platform.getRestaurantProfile",
  async (organizationId: string): Promise<RestaurantProfile | null> =>
    withPlatformRole({ orgId: organizationId }, async (tx) => {
      const [org] = await tx
        .select({
          id: organizations.id,
          name: organizations.name,
          status: organizations.status,
          createdAt: organizations.createdAt,
          venueType: organizations.venueType,
          serviceStyle: organizations.serviceStyle,
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (!org) return null;

      const [sub] = await tx
        .select({
          planSlug: plans.slug,
          planName: plans.name,
          status: subscriptions.status,
          billingCycle: subscriptions.billingCycle,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          trialEndsAt: subscriptions.trialEndsAt,
          cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
          suspendedBy: subscriptions.suspendedBy,
          maxOutlets: plans.maxOutlets,
          maxStaff: plans.maxStaff,
          maxMonthlyOrders: plans.maxMonthlyOrders,
        })
        .from(subscriptions)
        .innerJoin(plans, eq(plans.id, subscriptions.planId))
        .where(eq(subscriptions.organizationId, organizationId))
        .limit(1);

      const [usageRows, overrideRows, flagRows, invoiceRows, activity] = await Promise.all([
        tx.execute(sql`select metric, period, count from usage_records
          where organization_id = ${organizationId}
            and ((metric = 'monthly_orders' and period = ${usagePeriod()}) or metric in ('outlets', 'staff'))`),
        tx.execute(sql`select feature_key, limit_value, enabled from entitlement_overrides
          where organization_id = ${organizationId} order by feature_key`),
        tx.execute(sql`select flag_key, enabled from feature_flag_overrides
          where organization_id = ${organizationId} order by flag_key`),
        tx.execute(sql`select invoice_number, amount_paise, status, description, paid_at from subscription_invoices
          where organization_id = ${organizationId} order by created_at desc limit 6`),
        activityRows(tx, { limit: 15, organizationId }),
      ]);
      const usage = { outlets: 0, staff: 0, monthlyOrders: 0 };
      for (const r of usageRows.rows as { metric: string; count: number }[]) {
        if (r.metric === "outlets") usage.outlets = r.count;
        else if (r.metric === "staff") usage.staff = r.count;
        else if (r.metric === "monthly_orders") usage.monthlyOrders = r.count;
      }
      return {
        ...org,
        subscription: sub
          ? {
              planSlug: sub.planSlug,
              planName: sub.planName,
              status: sub.status,
              billingCycle: sub.billingCycle,
              currentPeriodEnd: sub.currentPeriodEnd,
              trialEndsAt: sub.trialEndsAt,
              cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
              suspendedBy: sub.suspendedBy,
            }
          : null,
        limits: sub
          ? {
              maxOutlets: sub.maxOutlets,
              maxStaff: sub.maxStaff,
              maxMonthlyOrders: sub.maxMonthlyOrders,
            }
          : null,
        usage,
        overrides: (
          overrideRows.rows as {
            feature_key: string;
            limit_value: number | null;
            enabled: boolean;
          }[]
        ).map((r) => ({ feature: r.feature_key, limit: r.limit_value, enabled: r.enabled })),
        flagOverrides: (flagRows.rows as { flag_key: string; enabled: boolean }[]).map((r) => ({
          flag: r.flag_key,
          enabled: r.enabled,
        })),
        invoices: (
          invoiceRows.rows as {
            invoice_number: string;
            amount_paise: string | number;
            status: string;
            description: string;
            paid_at: string | null;
          }[]
        ).map((r) => ({
          number: r.invoice_number,
          amountPaise: Number(r.amount_paise),
          status: r.status,
          description: r.description,
          paidAt: toDate(r.paid_at),
        })),
        activity,
      };
    }),
  { tenantScoped: false },
);

export const activityFilterSchema = z.object({
  action: z.string().trim().max(100).optional(),
});

/** What platform administrators have done, newest first, optionally one kind of action. */
export const listPlatformActivity = defineService(
  "platform.listPlatformActivity",
  async (raw: { action?: string } = {}): Promise<ActivityRow[]> => {
    const { action } = parseInput(activityFilterSchema, raw);
    return withPlatformRole({}, (tx) =>
      activityRows(tx, { limit: 200, action: action || undefined }),
    );
  },
  { tenantScoped: false },
);

const reasonSchema = z
  .string()
  .trim()
  .min(10, "Write a reason of at least 10 characters.")
  .max(500);

export const platformPlanInputSchema = z.object({
  planSlug: z.string().trim().min(1).max(60),
  billingCycle: z.enum(["monthly", "annual"]),
  reason: reasonSchema,
});

/**
 * Moves a restaurant to another plan or billing cycle on its behalf, for example after a sales call. It only changes the
 * plan and cycle: payment state and dates stay as they were. Audited with a written reason.
 */
export const platformChangePlan = defineService(
  "platform.changePlan",
  async (adminId: string, organizationId: string, raw: unknown): Promise<void> => {
    const input = parseInput(platformPlanInputSchema, raw);
    await withPlatformRole({ orgId: organizationId }, async (tx) => {
      // A fresh install has no plans until something asks for them.
      await ensureDefaultPlans(tx);
      const [plan] = await tx
        .select({ id: plans.id, name: plans.name, active: plans.active })
        .from(plans)
        .where(eq(plans.slug, input.planSlug))
        .limit(1);
      if (!plan || !plan.active) throw AppError.validation("Choose a plan that is on offer.");
      const [price] = await tx
        .select({ id: planPrices.id })
        .from(planPrices)
        .where(
          and(
            eq(planPrices.planId, plan.id),
            eq(planPrices.billingCycle, input.billingCycle),
            eq(planPrices.active, true),
          ),
        )
        .limit(1);
      if (!price) throw AppError.validation(`${plan.name} has no ${input.billingCycle} price.`);
      const [before] = await tx
        .select({ planId: subscriptions.planId, billingCycle: subscriptions.billingCycle })
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, organizationId))
        .limit(1);
      if (!before) {
        throw AppError.rule(
          "This restaurant has not started its subscription yet. It starts when the owner first opens Billing.",
        );
      }
      await tx
        .update(subscriptions)
        .set({ planId: plan.id, billingCycle: input.billingCycle, updatedAt: new Date() })
        .where(eq(subscriptions.organizationId, organizationId));
      await audit(tx, {
        organizationId,
        actor: { type: "platform", id: adminId },
        action: "subscription.plan_changed",
        entity: { type: "subscription", id: organizationId },
        reason: input.reason,
        before: { planId: before.planId, billingCycle: before.billingCycle },
        after: { planId: plan.id, plan: plan.name, billingCycle: input.billingCycle },
      });
    });
  },
  { tenantScoped: false },
);

export const MAX_TRIAL_EXTENSION_DAYS = 60;

export const trialExtensionSchema = z.object({
  days: z.coerce.number().int().min(1).max(MAX_TRIAL_EXTENSION_DAYS),
  reason: reasonSchema,
});

/** Gives a restaurant that is still on trial more days. Only a live trial can be extended, never a paid or ended plan. */
export const extendTrial = defineService(
  "platform.extendTrial",
  async (adminId: string, organizationId: string, raw: unknown): Promise<{ trialEndsAt: Date }> => {
    const input = parseInput(trialExtensionSchema, raw);
    return withPlatformRole({ orgId: organizationId }, async (tx) => {
      const [sub] = await tx
        .select({ status: subscriptions.status, trialEndsAt: subscriptions.trialEndsAt })
        .from(subscriptions)
        .where(eq(subscriptions.organizationId, organizationId))
        .for("update")
        .limit(1);
      if (!sub) {
        throw AppError.rule(
          "This restaurant has not started its subscription yet. It starts when the owner first opens Billing.",
        );
      }
      if (sub.status !== "trial") {
        throw AppError.rule(
          "Only a restaurant that is still on trial can have its trial extended.",
        );
      }
      const base = sub.trialEndsAt && sub.trialEndsAt > new Date() ? sub.trialEndsAt : new Date();
      const trialEndsAt = new Date(base.getTime() + input.days * 24 * 60 * 60 * 1000);
      await tx
        .update(subscriptions)
        .set({ trialEndsAt, updatedAt: new Date() })
        .where(eq(subscriptions.organizationId, organizationId));
      await audit(tx, {
        organizationId,
        actor: { type: "platform", id: adminId },
        action: "subscription.trial_extended",
        entity: { type: "subscription", id: organizationId },
        reason: input.reason,
        before: { trialEndsAt: sub.trialEndsAt?.toISOString() ?? null },
        after: { trialEndsAt: trialEndsAt.toISOString(), days: input.days },
      });
      return { trialEndsAt };
    });
  },
  { tenantScoped: false },
);
