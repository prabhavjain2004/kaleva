import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forSystem, withPlatformRole } from "@/lib/db/scope";
import { emitEvent } from "@/lib/outbox";
import { formatInZone } from "@/lib/time";
import { enqueueExport } from "@/modules/exports";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { audit } from "@/modules/audit";
import { forTenant, reachableBranchIds, type TenantContext } from "@/modules/access";
import { organizations } from "@/modules/tenancy/schema";
import { setOrganizationStatus } from "@/modules/tenancy";
import { assertAddonAllowed, assertCoreAllowed, loadOrganizationAccess, type AccessMode } from "./access";
import { getServiceInvoice, listServiceInvoices, type ServiceInvoiceView } from "./invoices";
import { featureFlagOverrides, featureFlags, subscriptions, tenantDeletions } from "./schema";
import type { FeatureFlagView } from "./types";

/**
 * Checks that the restaurant may use a module (PRD section 12.3). An optional add-on such as Inventory needs its own live
 * entitlement at an outlet the caller can reach, and the core subscription in its trial or paid state (not the payment window).
 * Any other key is a core feature: it needs the core subscription to be trial, paid or inside the payment window.
 * Enforced on the server. Hiding a button is never enough.
 */
export const requireEntitlement = defineService(
  "subscriptions.requireEntitlement",
  async (ctx: TenantContext, featureKey: string, branchId?: string): Promise<void> => {
    return forTenant(ctx, async (tx) => {
      const scope = branchId ? [branchId] : reachableBranchIds(ctx);
      const { outlets, products } = await loadOrganizationAccess(tx, ctx.orgId, scope);
      // An outlet that is not this restaurant's is not found, whatever it has paid for.
      if (branchId && !outlets.some((o) => o.branchId === branchId)) {
        throw AppError.notFound("We could not find that outlet.");
      }
      const isAddon = products.some((p) => p.slug === featureKey && p.kind === "addon");
      if (isAddon) await assertAddonAllowed(tx, ctx.orgId, featureKey, scope);
      else await assertCoreAllowed(tx, ctx.orgId, scope);
    });
  },
);

/**
 * The add-ons the restaurant may use right now at an outlet the caller can reach (Inventory, CRM). The menu and the
 * permission screens read this so nobody sees a module that has not been paid for. The services still refuse (requireEntitlement).
 */
export const listEnabledAddons = defineService(
  "subscriptions.listEnabledAddons",
  async (ctx: TenantContext): Promise<string[]> => {
    return forTenant(ctx, async (tx) => {
      const { outlets } = await loadOrganizationAccess(tx, ctx.orgId, reachableBranchIds(ctx));
      const live = new Set<string>();
      for (const outlet of outlets) for (const a of outlet.addons) if (a.usable) live.add(a.slug);
      return [...live];
    });
  },
);

export type SubscriptionBannerView = {
  mode: AccessMode;
  /** The soonest relevant date: when the trial or paid time ends, or the payment deadline. */
  at: Date | null;
  inTrial: boolean;
  /** Days left of the trial or paid time. Null when not relevant. */
  daysLeft: number | null;
};

/** What the staff app banner needs: is any outlet in trial, in the payment window, or restricted, and when. */
export const getSubscriptionBanner = defineService(
  "subscriptions.getSubscriptionBanner",
  async (ctx: TenantContext): Promise<SubscriptionBannerView> => {
    return forTenant(ctx, async (tx) => {
      const now = new Date();
      const { outlets } = await loadOrganizationAccess(tx, ctx.orgId, reachableBranchIds(ctx), now);
      const cores = outlets.map((o) => o.core).filter((c): c is NonNullable<typeof c> => c !== null);
      const restricted = cores.some((c) => c.state === "expired");
      const grace = cores.filter((c) => c.state === "grace");
      if (restricted) return { mode: "restricted" as const, at: null, inTrial: false, daysLeft: null };
      if (grace.length) {
        const at = new Date(Math.min(...grace.map((c) => c.graceEndsAt!.getTime())));
        return { mode: "grace" as const, at, inTrial: false, daysLeft: null };
      }
      const live = cores.filter((c) => c.endsAt !== null);
      const soonest = live.length ? new Date(Math.min(...live.map((c) => c.endsAt!.getTime()))) : null;
      const daysLeft = soonest ? Math.max(0, Math.ceil((soonest.getTime() - now.getTime()) / 86_400_000)) : null;
      const inTrial = cores.length > 0 && cores.every((c) => c.state === "trial");
      return { mode: "full" as const, at: soonest, inTrial, daysLeft };
    });
  },
);

export const DEFAULT_FLAGS: Array<{ key: string; description: string; defaultBool: boolean }> = [
  { key: "customer_phone_verification", description: "Customer OTP challenge at checkout", defaultBool: false },
  { key: "kitchen_station_routing", description: "Multi-counter item ticket split routing", defaultBool: true },
  { key: "online_payments_upi", description: "Direct UPI & Card payments on customer mobile checkout", defaultBool: false },
  { key: "inventory_auto_deduct", description: "Automatic stock deduction upon order confirmation", defaultBool: false },
  { key: "inventory_auto_sold_out", description: "Mark dishes sold out when an ingredient in their recipe reaches zero (needs automatic stock deduction)", defaultBool: false },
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

      await setOrganizationStatus(tx, ctx.orgId, "pending_deletion");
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
      await setOrganizationStatus(tx, ctx.orgId, sub?.status === "suspended" ? "suspended" : "active", {
        onlyFrom: "pending_deletion",
      });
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
