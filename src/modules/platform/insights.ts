import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { withPlatformRole } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { parseInput } from "./validate";
import { organizations } from "@/modules/tenancy/schema";
import { plans, subscriptions, usagePeriod } from "@/modules/subscriptions";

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
  /** Restaurants using each product (the core subscription and add-ons), counting only trials and paid time that has not ended. */
  restaurantsByPlan: { name: string; count: number }[];
  /** Revenue per 30 days from outlets that are paid up, at today's 30-day prices. Paise. */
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
  grace: "Payment due",
  suspended: "Suspended",
  cancelled: "Cancelled",
  expired: "Restricted",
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
          tx.execute(sql`select p.name, count(distinct be.organization_id)::int as count
          from branch_entitlements be join plans p on p.id = be.product_id
          join organizations o on o.id = be.organization_id and o.status <> 'deleted'
          where be.paid_through > now() or be.trial_ends_at > now()
          group by p.name order by count desc`),
          tx.execute(sql`select coalesce(sum(price.paise), 0)::bigint as mrr
          from branch_entitlements be
          join plans p on p.id = be.product_id
          cross join lateral (
            select (e.value->>'pricePaise')::bigint as paise
            from jsonb_array_elements(p.prices) e(value)
            where (e.value->>'durationDays')::int = 30 and (e.value->>'active')::boolean
            limit 1
          ) price
          where be.source <> 'trial' and be.paid_through > now() and be.cancelled_at is null`),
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
          where s.status in ('past_due', 'grace', 'expired') order by s.status_changed_at limit 8`),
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
               coalesce(u.count, 0)::int as orders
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
          where organization_id = ${organizationId} and kind = 'entitlement' order by feature_key`),
        tx.execute(sql`select feature_key as flag_key, enabled from entitlement_overrides
          where organization_id = ${organizationId} and kind = 'flag' order by feature_key`),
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
