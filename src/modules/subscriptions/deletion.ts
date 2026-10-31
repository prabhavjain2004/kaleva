import { and, eq, lte, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { forSystem, withScope } from "@/lib/db/scope";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { getFileStore, getPrivateFileStore } from "@/lib/storage";
import { audit } from "@/modules/audit";
import { orgCustomers } from "@/modules/crm/schema";
import { exportJobs } from "@/modules/exports/schema";
import { mediaAssets, privateFiles } from "@/modules/media/schema";
import { sessionParticipants } from "@/modules/orders/schema";
import { organizations } from "@/modules/tenancy/schema";
import { subscriptions, tenantDeletions } from "./schema";

/**
 * Deleting a restaurant after its grace period (Tech_8.6.3, UX_8.6.1).
 *
 * Financial records are kept for the period the law requires, so the restaurant's row, its
 * outlets, its bills, payments, refunds, invoices, orders, daily closes and the audit trail stay.
 * People's details are scrubbed from what stays (guest names and phones). Everything else is
 * removed: the team, the menu, the tables' codes, the public page and its address, guests, stock,
 * email and exports. The restaurant can no longer sign in or be reached by its address.
 *
 * Every table that carries an organisation must be classified below. A test fails when a new
 * table is added without a decision, so deletion can never silently miss one.
 */

/** Kept as they are: financial, legal, audit or structural records other kept rows depend on. */
export const DELETION_RETAIN = [
  "audit_logs",
  "support_access_grants",
  "branches",
  "tax_rates",
  "branch_counters",
  "areas",
  "tables",
  "table_sessions",
  "orders",
  "order_lines",
  "order_status_history",
  "order_revisions",
  "bills",
  "bill_lines",
  "bill_adjustments",
  "bill_splits",
  "payments",
  "online_payment_attempts",
  "refunds",
  "invoice_sequences",
  "reconciliation_records",
  "daily_closes",
  "expense_categories",
  "expense_entries",
  "ingredients",
  "stock_locations",
  "stock_movements",
  "subscriptions",
  "subscription_invoices",
  "usage_records",
  "tenant_deletions",
  "menu_change_log",
  "ticket_status_history",
  "preparation_tickets",
  "ticket_items",
  "loyalty_ledgers",
  "customer_consents",
  "stations",
  // Accounting records: what was bought, from whom, and what the books say.
  "suppliers",
  "purchase_orders",
  "purchase_order_lines",
  "supplier_invoices",
  "coupons",
  "coupon_redemptions",
  "customer_bill_links",
  // What the restaurant paid Kaleva, and what it held: financial records and the history behind them.
  "branch_entitlements",
  "entitlement_events",
  "subscription_payments",
  "subscription_payment_lines",
  "subscription_refunds",
  "promo_redemptions",
  "mandates",
  "mandate_events",
] as const;

/** Kept, but personal details are removed from them. */
export const DELETION_SCRUB = ["session_participants", "org_customers"] as const;

/** Removed completely. Deleted in repeated passes, so the order does not matter. */
export const DELETION_PURGE = [
  "outbox_events",
  "invitations",
  "permission_set_items",
  "permission_sets",
  "staff_assignment_branches",
  "staff_assignment_stations",
  "staff_assignments",
  "organization_memberships",
  "session_organizations",
  "onboarding_events",
  "onboarding_progress",
  "handles",
  "public_page_settings",
  "qr_credentials",
  "service_charge_settings",
  "branch_hours",
  "branch_special_hours",
  "branch_settings",
  "item_modifier_groups",
  "modifier_groups",
  "modifiers",
  "branch_item_overrides",
  "branch_menu_settings",
  "branch_modifier_overrides",
  "menu_schedules",
  "featured_items",
  "media_assets",
  "private_files",
  "notifications",
  "service_requests",
  "recipes",
  "menu_categories",
  "menu_items",
  "item_variants",
  "entitlement_overrides",
  "feature_flag_overrides",
  "email_jobs",
  "email_unsubscribes",
  "export_jobs",
  "back_office_settings",
  "purchase_order_counters",
  "loyalty_rules",
  "guest_feedback",
  "printers",
  "print_jobs",
  "api_keys",
  "webhook_endpoints",
  "webhook_deliveries",
  "menu_item_translations",
  "menu_category_translations",
  // People's credentials and working data: PINs, notice bookkeeping, payment preference and custom dashboards.
  "staff_pins",
  "billing_notices",
  "billing_accounts",
  "dashboards",
] as const;

const MAX_PASSES = 6;

async function purgePass(tx: Tx, organizationId: string, remaining: string[]): Promise<string[]> {
  const failed: string[] = [];
  for (const table of remaining) {
    try {
      await tx.transaction(async (sp) => {
        await sp.execute(sql.raw(`delete from "${table}" where organization_id = '${organizationId}'`));
      });
    } catch {
      // A row elsewhere still points at this one. It is tried again after the others are gone.
      failed.push(table);
    }
  }
  return failed;
}

async function countLeft(tx: Tx, organizationId: string, table: string): Promise<number> {
  const res = await tx.execute(
    sql.raw(`select count(*)::int as n from "${table}" where organization_id = '${organizationId}'`),
  );
  return Number((res.rows[0] as { n: number } | undefined)?.n ?? 0);
}

export type DeletionResult = { executed: number; failed: number };

/**
 * Removes every restaurant whose grace period has ended. Safe to run daily and repeatedly: a
 * restaurant is handled once, in one transaction, and a failure leaves it untouched.
 */
export const executeDueDeletions = defineService(
  "subscriptions.executeDueDeletions",
  async (now: Date = new Date()): Promise<DeletionResult> => {
    const due = await forSystem((tx) =>
      tx
        .select({ id: tenantDeletions.id, organizationId: tenantDeletions.organizationId })
        .from(tenantDeletions)
        .where(and(eq(tenantDeletions.status, "pending"), lte(tenantDeletions.scheduledFor, now)))
        .limit(20),
    );

    const result: DeletionResult = { executed: 0, failed: 0 };
    for (const request of due) {
      const orgId = request.organizationId;
      const files: { key: string; url: string }[] = [];
      const privateKeys: string[] = [];
      try {
        await withScope({ orgId, branchIds: "*", system: true }, async (tx) => {
          // Re-check inside the transaction: it may have been cancelled a moment ago.
          const [row] = await tx
            .select({ status: tenantDeletions.status })
            .from(tenantDeletions)
            .where(eq(tenantDeletions.id, request.id))
            .for("update");
          if (row?.status !== "pending") return;

          files.push(
            ...(await tx.select({ key: mediaAssets.key, url: mediaAssets.url }).from(mediaAssets)),
          );

          privateKeys.push(
            ...(await tx.select({ key: privateFiles.key }).from(privateFiles)).map((f) => f.key),
            ...(await tx.select({ key: exportJobs.storageKey }).from(exportJobs))
              .map((f) => f.key)
              .filter((k): k is string => !!k),
          );

          // 1. Scrub people's details from the rows that stay.
          await tx
            .update(sessionParticipants)
            .set({
              displayName: "Guest",
              phoneEncrypted: "",
              phoneHash: "deleted",
              deviceTokenHash: sql`'deleted:' || ${sessionParticipants.id}::text`,
            })
            .where(eq(sessionParticipants.organizationId, orgId));
          await tx
            .update(orgCustomers)
            .set({
              name: null,
              phone: null,
              phoneHash: sql`'deleted:' || ${orgCustomers.id}::text`,
              updatedAt: now,
            })
            .where(eq(orgCustomers.organizationId, orgId));

          // 2. Remove the rest, in passes.
          let remaining: string[] = [...DELETION_PURGE];
          for (let pass = 0; pass < MAX_PASSES && remaining.length > 0; pass += 1) {
            remaining = await purgePass(tx, orgId, remaining);
          }
          if (remaining.length > 0) {
            throw new Error(`Could not remove: ${remaining.join(", ")}`);
          }
          for (const table of DELETION_PURGE) {
            if ((await countLeft(tx, orgId, table)) > 0) {
              throw new Error(`Rows are left in ${table}`);
            }
          }

          // 3. The restaurant itself keeps only what a kept record needs.
          await tx
            .update(organizations)
            .set({
              name: "Deleted restaurant",
              status: "deleted",
              venueType: null,
              outletBand: null,
              menuSameness: null,
              prepStyle: null,
              serviceStyle: null,
              teamSize: null,
              menuStart: null,
              updatedAt: now,
            })
            .where(eq(organizations.id, orgId));
          await tx
            .update(subscriptions)
            .set({ status: "cancelled", updatedAt: now })
            .where(eq(subscriptions.organizationId, orgId));
          await tx
            .update(tenantDeletions)
            .set({ status: "executed", executedAt: now, updatedAt: now })
            .where(eq(tenantDeletions.id, request.id));
          await audit(tx, {
            organizationId: orgId,
            actor: { type: "system" },
            action: "tenant.deleted",
            entity: { type: "organization", id: orgId },
            after: { removed: DELETION_PURGE.length, kept: DELETION_RETAIN.length },
          });
        });
        // Pictures are removed from storage after the database has committed. Best effort.
        const store = getFileStore();
        for (const f of files) {
          await store.remove(f.key, f.url).catch(() => undefined);
        }
        const privateStore = getPrivateFileStore();
        for (const key of privateKeys) {
          await privateStore?.remove(key).catch(() => undefined);
        }
        result.executed += 1;
      } catch (error) {
        logger.error("tenant deletion failed", {
          organizationId: orgId,
          error: error instanceof Error ? error.message : String(error),
        });
        result.failed += 1;
      }
    }
    return result;
  },
  { tenantScoped: false },
);
