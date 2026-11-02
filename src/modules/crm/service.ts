import { and, asc, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { requireEntitlement } from "@/modules/subscriptions";
import { audit } from "@/modules/audit";
import { billAdjustments, bills, COUPON_REASON_PREFIX, readReceiptToken, recalculateBillTx } from "@/modules/billing";
import {
  decryptPhone,
  encryptPhone,
  maskPhoneNumber,
  normalizeIndianPhone,
  phoneLookupHash,
} from "@/modules/orders";
import { assertBranchVisible, currentBusinessDate } from "@/modules/tenancy";
import {
  CONSENT_PURPOSES,
  couponRedemptions,
  coupons,
  customerBillLinks,
  customerConsents,
  guestFeedback,
  loyaltyLedgers,
  loyaltyRules,
  orgCustomers,
  type ConsentPurpose,
} from "./schema";
import { linkAccountForBillTx } from "./account-links";

/**
 * Guest records, consent, loyalty, coupons and feedback (Tech_9.4, PRD_9.4, UX_9.4).
 *
 * Rules that shape this file:
 *  - A guest belongs to one restaurant.
 *  - Visits are linked only through a *verified* phone number. Phone verification is not built
 *    (PRD_9.8), so nothing here matches or merges guests by phone. A person at the desk attaches a
 *    paid bill to a guest, and that is recorded as their decision.
 *  - Phones are encrypted and shown masked. Seeing a full number needs a permission and is audited.
 *  - Marketing consent is explicit and can be taken back. Marketing lists include only people who agreed.
 *  - Loyalty and coupon rules are decided on the server.
 */
function needView(ctx: TenantContext): void {
  if (!can(ctx, "customers.view")) throw AppError.forbidden("You do not have permission to see guests.");
}
/**
 * The guest book is the CRM add-on: without it the screens, the services behind them and the guest list all refuse.
 * Enforced here, not only in the menu (braindump A162).
 */
async function requireCrm(ctx: TenantContext): Promise<void> {
  await requireEntitlement(ctx, "crm");
}

function needManage(ctx: TenantContext): void {
  if (!can(ctx, "customers.manage")) throw AppError.forbidden("You do not have permission to change guest records.");
}
function needAdmin(ctx: TenantContext): void {
  if (ctx.kind !== "admin") throw AppError.forbidden("Only an Admin can change these rules.");
}

/* ---------- Guests ---------- */

/**
 * What a person may see of a guest (PRD section 10). The name, a masked number and the points balance come with
 * `customers.view`. Visits and history, spending and marketing choices each need their own permission, and a hidden
 * value is `null`, never a made-up zero.
 */
export type CustomerView = {
  id: string;
  name: string | null;
  maskedPhone: string;
  visitCount: number | null;
  totalSpendPaise: number | null;
  loyaltyBalance: number;
  lastVisitAt: Date | null;
  consents: Record<ConsentPurpose, boolean> | null;
};

type GuestCaps = { history: boolean; spend: boolean; marketing: boolean };

function guestCaps(ctx: TenantContext): GuestCaps {
  return {
    history: can(ctx, "customers.view_history"),
    spend: can(ctx, "customers.view_spend"),
    marketing: can(ctx, "customers.marketing"),
  };
}

const NO_CONSENT: Record<ConsentPurpose, boolean> = {
  marketing_sms: false,
  marketing_whatsapp: false,
  marketing_email: false,
  receipt_whatsapp: false,
  loyalty: false,
};

/** A marketing purpose is a promotional message, which is separate from receipts and loyalty. */
export function isMarketingPurpose(purpose: string): boolean {
  return purpose.startsWith("marketing_");
}

export async function latestConsents(tx: Tx, customerIds: string[]): Promise<Map<string, Record<ConsentPurpose, boolean>>> {
  const out = new Map<string, Record<ConsentPurpose, boolean>>();
  for (const id of customerIds) out.set(id, { ...NO_CONSENT });
  if (customerIds.length === 0) return out;
  const rows = await tx
    .select()
    .from(customerConsents)
    .where(inArray(customerConsents.customerId, customerIds))
    .orderBy(asc(customerConsents.createdAt), asc(customerConsents.id));
  for (const r of rows) {
    const entry = out.get(r.customerId);
    if (entry) entry[r.purpose as ConsentPurpose] = r.granted;
  }
  return out;
}

function toView(c: typeof orgCustomers.$inferSelect, consents: Record<ConsentPurpose, boolean>, caps: GuestCaps): CustomerView {
  let masked = "••••";
  try {
    if (c.phone) masked = maskPhoneNumber(decryptPhone(c.phone));
  } catch {
    masked = "••••";
  }
  return {
    id: c.id,
    name: c.name,
    maskedPhone: masked,
    visitCount: caps.history ? c.visitCount : null,
    totalSpendPaise: caps.spend ? c.totalSpendPaise : null,
    loyaltyBalance: c.loyaltyBalance,
    lastVisitAt: caps.history ? c.lastVisitAt : null,
    consents: caps.marketing ? consents : null,
  };
}

export const createCustomer = defineService(
  "crm.createCustomer",
  async (
    ctx: TenantContext,
    input: { name: string; phone: string; notes?: string; consents?: Partial<Record<ConsentPurpose, boolean>> },
  ): Promise<{ id: string }> => {
    await requireCrm(ctx);
    needManage(ctx);
    if (CONSENT_PURPOSES.some((p) => isMarketingPurpose(p) && input.consents?.[p]) && !can(ctx, "customers.marketing")) {
      throw AppError.forbidden("You do not have permission to record marketing choices.");
    }
    const name = input.name?.trim() ?? "";
    if (name.length < 2 || name.length > 60 || /[<>\u0000-\u001F]/.test(name)) {
      throw AppError.validation("Enter the guest's name, 2 to 60 characters.", { name: ["Enter the guest's name, 2 to 60 characters."] });
    }
    const phone = normalizeIndianPhone(input.phone ?? "");
    if (!phone) throw AppError.validation("Enter a 10-digit mobile number.", { phone: ["Enter a 10-digit mobile number."] });
    return forTenant(ctx, async (tx) => {
      const hash = phoneLookupHash(phone);
      const dup = await tx.select({ id: orgCustomers.id }).from(orgCustomers).where(eq(orgCustomers.phoneHash, hash)).limit(1);
      if (dup.length > 0) {
        throw AppError.validation("A guest with that number already exists.", { phone: ["A guest with that number already exists."] });
      }
      const [row] = await tx
        .insert(orgCustomers)
        .values({
          organizationId: ctx.orgId,
          name,
          phone: encryptPhone(phone),
          phoneHash: hash,
          phoneLast4: phone.slice(-4),
          notes: input.notes?.trim() || null,
        })
        .returning({ id: orgCustomers.id });
      if (!row) throw new Error("Insert returned no row");
      for (const purpose of CONSENT_PURPOSES) {
        if (input.consents?.[purpose]) {
          await tx.insert(customerConsents).values({
            organizationId: ctx.orgId,
            customerId: row.id,
            purpose,
            granted: true,
            source: "staff_entry",
            recordedById: ctx.userId,
          });
        }
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.created",
        entity: { type: "customer", id: row.id },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

export const listCustomers = defineService(
  "crm.listCustomers",
  async (ctx: TenantContext, options: { search?: string; limit?: number } = {}): Promise<CustomerView[]> => {
    await requireCrm(ctx);
    needView(ctx);
    return forTenant(ctx, async (tx) => {
      const term = options.search?.trim();
      const rows = await tx
        .select()
        .from(orgCustomers)
        .where(term ? or(ilike(orgCustomers.name, `%${term.replace(/[%_]/g, "")}%`), eq(orgCustomers.phoneLast4, term.slice(-4))) : undefined)
        .orderBy(desc(orgCustomers.lastVisitAt), asc(orgCustomers.name))
        .limit(Math.min(options.limit ?? 100, 300));
      const consents = await latestConsents(tx, rows.map((r) => r.id));
      const caps = guestCaps(ctx);
      return rows.map((r) => toView(r, consents.get(r.id)!, caps));
    });
  },
);

export const getCustomer = defineService(
  "crm.getCustomer",
  async (ctx: TenantContext, customerId: string) => {
    await requireCrm(ctx);
    needView(ctx);
    return forTenant(ctx, async (tx) => {
      const [row] = await tx.select().from(orgCustomers).where(eq(orgCustomers.id, customerId)).limit(1);
      if (!row) throw AppError.notFound("Guest not found.");
      const caps = guestCaps(ctx);
      const consents = await latestConsents(tx, [row.id]);
      const ledger = caps.history
        ? await tx
            .select()
            .from(loyaltyLedgers)
            .where(eq(loyaltyLedgers.customerId, customerId))
            .orderBy(desc(loyaltyLedgers.createdAt))
            .limit(20)
        : [];
      // Opening a guest's profile is recorded, so a curious look can be traced (PRD section 10.6).
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.profile_viewed",
        entity: { type: "customer", id: customerId },
        requestId: ctx.requestId ?? null,
      });
      return {
        ...toView(row, consents.get(row.id)!, caps),
        notes: row.notes,
        ledger: ledger.map((l) => ({ id: l.id, pointsChange: l.pointsChange, reason: l.reason, note: l.note, createdAt: l.createdAt })),
      };
    });
  },
);

/** The full number. A permission is needed and every view is recorded (UX_9.4.1). */
export const revealCustomerPhone = defineService(
  "crm.revealCustomerPhone",
  async (ctx: TenantContext, customerId: string): Promise<string> => {
    await requireCrm(ctx);
    if (!can(ctx, "customers.view_full_phone")) {
      throw AppError.forbidden("You do not have permission to see full phone numbers.");
    }
    return forTenant(ctx, async (tx) => {
      const [row] = await tx.select({ phone: orgCustomers.phone }).from(orgCustomers).where(eq(orgCustomers.id, customerId)).limit(1);
      if (!row?.phone) throw AppError.notFound("Guest not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.phone_viewed",
        entity: { type: "customer", id: customerId },
        requestId: ctx.requestId ?? null,
      });
      return decryptPhone(row.phone);
    });
  },
);

export const updateCustomer = defineService(
  "crm.updateCustomer",
  async (ctx: TenantContext, customerId: string, patch: { name?: string; notes?: string }): Promise<void> => {
    await requireCrm(ctx);
    needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const set: Partial<typeof orgCustomers.$inferInsert> = { updatedAt: new Date() };
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (name.length < 2 || name.length > 60 || /[<>\u0000-\u001F]/.test(name)) {
          throw AppError.validation("Enter the guest's name, 2 to 60 characters.", { name: ["Enter the guest's name, 2 to 60 characters."] });
        }
        set.name = name;
      }
      if (patch.notes !== undefined) set.notes = patch.notes.trim().slice(0, 500) || null;
      const updated = await tx.update(orgCustomers).set(set).where(eq(orgCustomers.id, customerId)).returning({ id: orgCustomers.id });
      if (updated.length === 0) throw AppError.notFound("Guest not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.updated",
        entity: { type: "customer", id: customerId },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Consent is explicit and can be taken back. Each change is its own row, so the history is kept. */
export const setCustomerConsent = defineService(
  "crm.setCustomerConsent",
  async (ctx: TenantContext, customerId: string, purpose: ConsentPurpose, granted: boolean): Promise<void> => {
    await requireCrm(ctx);
    needManage(ctx);
    if (!(CONSENT_PURPOSES as readonly string[]).includes(purpose)) {
      throw AppError.validation("Choose what the guest agreed to.");
    }
    // A promotional channel is the guest's separate choice, and only someone trusted with marketing records it.
    if (isMarketingPurpose(purpose) && !can(ctx, "customers.marketing")) {
      throw AppError.forbidden("You do not have permission to record marketing choices.");
    }
    return forTenant(ctx, async (tx) => {
      const [row] = await tx.select({ id: orgCustomers.id }).from(orgCustomers).where(eq(orgCustomers.id, customerId)).limit(1);
      if (!row) throw AppError.notFound("Guest not found.");
      await tx.insert(customerConsents).values({
        organizationId: ctx.orgId,
        customerId,
        purpose,
        granted,
        source: "staff_entry",
        recordedById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.consent_changed",
        entity: { type: "customer", id: customerId },
        after: { purpose, granted },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export type MarketingChannel = "marketing_sms" | "marketing_whatsapp" | "marketing_email";

/**
 * Only guests whose latest answer for that channel is yes (UX_9.4.1). Ordering food is not agreement to promotions, and a
 * guest who took their yes back is never listed. Needs the marketing permission and the CRM module.
 */
export const listMarketingAudience = defineService(
  "crm.listMarketingAudience",
  async (ctx: TenantContext, channel: MarketingChannel = "marketing_sms"): Promise<CustomerView[]> => {
    needView(ctx);
    if (!can(ctx, "customers.marketing")) {
      throw AppError.forbidden("You do not have permission to see marketing choices.");
    }
    await requireEntitlement(ctx, "crm");
    const all = await listCustomers(ctx, { limit: 300 });
    return all.filter((c) => c.consents?.[channel] === true);
  },
);

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let text = String(value);
  // A cell that starts with a formula character is made harmless in a spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/**
 * The guest list as a CSV, for the people who may download it (PRD section 10.3). The full phone number needs its own permission,
 * spending needs its own, and marketing choices need the marketing permission and the CRM module. Every export is recorded with
 * who took it and how many guests it held. Nothing is ever turned into promotional consent by exporting or importing.
 */
export const exportCustomers = defineService(
  "crm.exportCustomers",
  async (ctx: TenantContext): Promise<{ filename: string; csv: string; count: number }> => {
    if (!can(ctx, "customers.export")) throw AppError.forbidden("You do not have permission to export the guest list.");
    await requireCrm(ctx);
    const caps = { ...guestCaps(ctx), phone: can(ctx, "customers.view_full_phone") };
    let includeMarketing = caps.marketing;
    if (includeMarketing) {
      try {
        await requireEntitlement(ctx, "crm");
      } catch {
        includeMarketing = false;
      }
    }
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(orgCustomers).orderBy(asc(orgCustomers.name)).limit(20_000);
      const consents = includeMarketing ? await latestConsents(tx, rows.map((r) => r.id)) : new Map<string, Record<ConsentPurpose, boolean>>();
      const header = ["Name", "Phone"];
      if (caps.history) header.push("Visits", "Last visit");
      if (caps.spend) header.push("Total spend (rupees)");
      if (includeMarketing) header.push("Agreed to SMS offers", "Agreed to WhatsApp offers", "Agreed to email offers");
      const lines = [header.map(csvCell).join(",")];
      for (const r of rows) {
        let phone = "";
        try {
          if (r.phone) phone = caps.phone ? decryptPhone(r.phone) : maskPhoneNumber(decryptPhone(r.phone));
        } catch {
          phone = "";
        }
        const cells: (string | number | null)[] = [r.name, phone];
        if (caps.history) cells.push(r.visitCount, r.lastVisitAt ? r.lastVisitAt.toISOString().slice(0, 10) : null);
        if (caps.spend) cells.push((r.totalSpendPaise / 100).toFixed(2));
        if (includeMarketing) {
          const c = consents.get(r.id) ?? NO_CONSENT;
          cells.push(c.marketing_sms ? "yes" : "no", c.marketing_whatsapp ? "yes" : "no", c.marketing_email ? "yes" : "no");
        }
        lines.push(cells.map(csvCell).join(","));
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.exported",
        entity: { type: "customer_list", id: null },
        after: { count: rows.length, fullPhone: caps.phone, spend: caps.spend, marketing: includeMarketing },
        requestId: ctx.requestId ?? null,
      });
      return { filename: "guests.csv", csv: lines.join("\r\n") + "\r\n", count: rows.length };
    });
  },
);

export type RetentionSummary = { guests: number; repeatGuests: number; activeLast30Days: number; averageSpendPaise: number };

export const getRetentionSummary = defineService(
  "crm.getRetentionSummary",
  async (ctx: TenantContext): Promise<RetentionSummary> => {
    await requireCrm(ctx);
    needView(ctx);
    if (!can(ctx, "customers.view_spend")) {
      throw AppError.forbidden("You do not have permission to see what guests spend.");
    }
    return forTenant(ctx, async (tx) => {
      const since = new Date(Date.now() - 30 * 86_400_000);
      const [row] = await tx
        .select({
          guests: sql<number>`count(*)::int`,
          repeat: sql<number>`count(*) filter (where ${orgCustomers.visitCount} >= 2)::int`,
          active: sql<number>`count(*) filter (where ${orgCustomers.lastVisitAt} >= ${since})::int`,
          spend: sql<string>`coalesce(sum(${orgCustomers.totalSpendPaise}), 0)`,
          visits: sql<string>`coalesce(sum(${orgCustomers.visitCount}), 0)`,
        })
        .from(orgCustomers);
      const visits = Number(row?.visits ?? 0);
      return {
        guests: row?.guests ?? 0,
        repeatGuests: row?.repeat ?? 0,
        activeLast30Days: row?.active ?? 0,
        averageSpendPaise: visits > 0 ? Math.round(Number(row?.spend ?? 0) / visits) : 0,
      };
    });
  },
);

/* ---------- Loyalty ---------- */

export type LoyaltyRulesView = {
  enabled: boolean;
  pointsPerBlock: number;
  blockPaise: number;
  pointValuePaise: number;
  minRedeemPoints: number;
};

const DEFAULT_RULES: LoyaltyRulesView = { enabled: false, pointsPerBlock: 1, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 10 };

export async function readRules(tx: Tx, organizationId: string): Promise<LoyaltyRulesView> {
  const [r] = await tx.select().from(loyaltyRules).where(eq(loyaltyRules.organizationId, organizationId)).limit(1);
  return r
    ? { enabled: r.enabled, pointsPerBlock: r.pointsPerBlock, blockPaise: r.blockPaise, pointValuePaise: r.pointValuePaise, minRedeemPoints: r.minRedeemPoints }
    : DEFAULT_RULES;
}

/** Points for a bill: "1 point for every Rs 100" is `pointsPerBlock` per `blockPaise`, rounded down. */
export function pointsForBill(totalPaise: number, rules: Pick<LoyaltyRulesView, "pointsPerBlock" | "blockPaise">): number {
  if (totalPaise <= 0) return 0;
  return Math.floor(totalPaise / rules.blockPaise) * rules.pointsPerBlock;
}

export const getLoyaltyRules = defineService(
  "crm.getLoyaltyRules",
  async (ctx: TenantContext): Promise<LoyaltyRulesView> => {
    await requireCrm(ctx);
    needView(ctx);
    return forTenant(ctx, (tx) => readRules(tx, ctx.orgId));
  },
);

export const saveLoyaltyRules = defineService(
  "crm.saveLoyaltyRules",
  async (ctx: TenantContext, input: LoyaltyRulesView): Promise<void> => {
    await requireCrm(ctx);
    needAdmin(ctx);
    for (const v of [input.pointsPerBlock, input.blockPaise, input.pointValuePaise, input.minRedeemPoints]) {
      if (!Number.isInteger(v) || v <= 0) throw AppError.validation("Every number must be a whole number above zero.");
    }
    await forTenant(ctx, async (tx) => {
      await tx
        .insert(loyaltyRules)
        .values({ organizationId: ctx.orgId, ...input })
        .onConflictDoUpdate({ target: loyaltyRules.organizationId, set: { ...input, updatedAt: new Date() } });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "coupon.updated",
        entity: { type: "loyalty_rules", id: ctx.orgId },
        after: input,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/**
 * A person at the desk attaches a *paid* bill to a guest. Once per bill. It counts a visit and the
 * spend, and awards points when the loyalty rule is on and the guest agreed to loyalty (PRD_9.4.2).
 *
 * Spend and points are counted on what the guest kept: the bill total less anything already refunded (issue #53). Tax and service
 * charge still count, as before; whether they should is a product rule (docs/braindump.md). A refund made after this link takes
 * the points and spend back: see `reverseLoyaltyForRefundTx`.
 */
export const linkBillToCustomer = defineService(
  "crm.linkBillToCustomer",
  async (ctx: TenantContext, customerId: string, billId: string): Promise<{ pointsAwarded: number }> => {
    needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);
      if (bill.status !== "paid") throw AppError.rule("Only a paid bill can be attached to a guest.");
      if (bill.isTest) throw AppError.rule("A practice bill cannot be attached to a guest.");
      const [customer] = await tx.select().from(orgCustomers).where(eq(orgCustomers.id, customerId)).for("update");
      if (!customer) throw AppError.notFound("Guest not found.");

      const already = await tx.select({ id: customerBillLinks.id }).from(customerBillLinks).where(eq(customerBillLinks.billId, billId)).limit(1);
      if (already.length > 0) throw AppError.rule("This bill is already attached to a guest.");

      const rules = await readRules(tx, ctx.orgId);
      const consents = await latestConsents(tx, [customerId]);
      const loyaltyOk = rules.enabled && consents.get(customerId)?.loyalty === true;
      const keptPaise = Math.max(0, bill.totalPaise - bill.refundedPaise);
      const points = loyaltyOk ? pointsForBill(keptPaise, rules) : 0;
      const now = new Date();

      await tx.insert(customerBillLinks).values({
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        customerId,
        billId,
        spendPaise: keptPaise,
        pointsAwarded: points,
        linkedById: ctx.userId,
      });
      await tx
        .update(orgCustomers)
        .set({
          visitCount: sql`${orgCustomers.visitCount} + ${keptPaise > 0 ? 1 : 0}`,
          totalSpendPaise: sql`${orgCustomers.totalSpendPaise} + ${keptPaise}`,
          loyaltyBalance: sql`${orgCustomers.loyaltyBalance} + ${points}`,
          lastVisitAt: now,
          updatedAt: now,
        })
        .where(eq(orgCustomers.id, customerId));
      if (points > 0) {
        await tx.insert(loyaltyLedgers).values({
          organizationId: ctx.orgId,
          customerId,
          pointsChange: points,
          reason: "order_earned",
          referenceType: "bill",
          referenceId: billId,
          createdById: ctx.userId,
        });
      }
      // Staff have matched this guest to a bill, so the Google account that ordered at the table can now be recognised (issue #76).
      const accountLinked = await linkAccountForBillTx(tx, ctx.orgId, { id: bill.id, tableSessionId: bill.tableSessionId }, customerId);
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "customer.updated",
        entity: { type: "customer", id: customerId },
        after: { billId, spendPaise: keptPaise, pointsAwarded: points, accountLinked },
        requestId: ctx.requestId ?? null,
      });
      return { pointsAwarded: points };
    });
  },
);

/**
 * Takes a guest's points and spend back after a refund on a bill that was attached to them (issue #53). Runs for the `bill.refunded`
 * event, inside the dispatcher's transaction, and does nothing for a bill no guest was attached to.
 *
 * It works from what the guest has kept: the bill total less the refunds so far. The spend counted on the link is lowered to that,
 * the guest's total spend falls by the difference, and the points still held from this bill are cut in the same proportion, as a
 * negative ledger row. A bill refunded in full also takes back the visit. The balance never goes below zero: if the guest has
 * already spent the points, only what is left is taken. Running it again with nothing new refunded changes nothing, because the
 * link already holds the kept amount.
 */
export async function reverseLoyaltyForRefundTx(
  tx: Tx,
  billId: string,
): Promise<{ pointsReversed: number; spendReversedPaise: number }> {
  const none = { pointsReversed: 0, spendReversedPaise: 0 };
  const [link] = await tx.select().from(customerBillLinks).where(eq(customerBillLinks.billId, billId)).for("update");
  if (!link) return none;
  const [bill] = await tx
    .select({ totalPaise: bills.totalPaise, refundedPaise: bills.refundedPaise })
    .from(bills)
    .where(eq(bills.id, billId))
    .limit(1);
  if (!bill) return none;

  const keptPaise = Math.max(0, Math.min(link.spendPaise, bill.totalPaise - bill.refundedPaise));
  const spendReversedPaise = link.spendPaise - keptPaise;
  if (spendReversedPaise <= 0) return none;

  const [customer] = await tx.select().from(orgCustomers).where(eq(orgCustomers.id, link.customerId)).for("update");
  if (!customer) return none;

  // Points still held from this bill: what it awarded, less what earlier refunds already took back.
  const taken = await tx
    .select({ pointsChange: loyaltyLedgers.pointsChange })
    .from(loyaltyLedgers)
    .where(
      and(
        eq(loyaltyLedgers.customerId, link.customerId),
        eq(loyaltyLedgers.referenceType, "bill"),
        eq(loyaltyLedgers.referenceId, billId),
        eq(loyaltyLedgers.reason, "refund_reversed"),
      ),
    );
  const alreadyTaken = taken.reduce((sum, r) => sum - r.pointsChange, 0);
  const held = Math.max(0, link.pointsAwarded - alreadyTaken);
  const keep = link.spendPaise > 0 ? Math.floor((held * keptPaise) / link.spendPaise) : 0;
  const pointsReversed = Math.min(held - keep, customer.loyaltyBalance);
  const now = new Date();

  await tx.update(customerBillLinks).set({ spendPaise: keptPaise, updatedAt: now }).where(eq(customerBillLinks.id, link.id));
  await tx
    .update(orgCustomers)
    .set({
      totalSpendPaise: sql`greatest(${orgCustomers.totalSpendPaise} - ${spendReversedPaise}, 0)`,
      visitCount: sql`greatest(${orgCustomers.visitCount} - ${keptPaise === 0 ? 1 : 0}, 0)`,
      loyaltyBalance: sql`${orgCustomers.loyaltyBalance} - ${pointsReversed}`,
      updatedAt: now,
    })
    .where(eq(orgCustomers.id, link.customerId));
  if (pointsReversed > 0) {
    await tx.insert(loyaltyLedgers).values({
      organizationId: link.organizationId,
      customerId: link.customerId,
      pointsChange: -pointsReversed,
      reason: "refund_reversed",
      referenceType: "bill",
      referenceId: billId,
      note: pointsReversed < held - keep ? "The guest had already used some of these points" : null,
      createdById: null,
    });
  }
  await audit(tx, {
    organizationId: link.organizationId,
    branchId: link.branchId,
    actor: { type: "system" },
    action: "customer.updated",
    entity: { type: "customer", id: link.customerId },
    after: { billId, refundReversal: true, spendReversedPaise, pointsReversed },
  });
  return { pointsReversed, spendReversedPaise };
}

/** A manual change with a reason, for a mistake or a gift. The balance never goes below zero. */
export const adjustLoyaltyPoints = defineService(
  "crm.adjustLoyaltyPoints",
  async (ctx: TenantContext, customerId: string, delta: number, reason: string): Promise<{ balance: number }> => {
    await requireCrm(ctx);
    needManage(ctx);
    if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
      throw AppError.validation("Enter a whole number of points, more or less than zero.", { points: ["Enter a whole number of points."] });
    }
    const why = reason?.trim() ?? "";
    if (why.length < 3) throw AppError.validation("Say why, in a few words.", { reason: ["Say why, in a few words."] });
    return forTenant(ctx, async (tx) => {
      const updated = await tx
        .update(orgCustomers)
        .set({ loyaltyBalance: sql`${orgCustomers.loyaltyBalance} + ${delta}`, updatedAt: new Date() })
        .where(and(eq(orgCustomers.id, customerId), sql`${orgCustomers.loyaltyBalance} + ${delta} >= 0`))
        .returning({ balance: orgCustomers.loyaltyBalance });
      if (updated.length === 0) {
        const [exists] = await tx.select({ id: orgCustomers.id }).from(orgCustomers).where(eq(orgCustomers.id, customerId)).limit(1);
        if (!exists) throw AppError.notFound("Guest not found.");
        throw AppError.rule("That would take the points below zero.");
      }
      await tx.insert(loyaltyLedgers).values({
        organizationId: ctx.orgId,
        customerId,
        pointsChange: delta,
        reason: "manual_adjustment",
        referenceType: "manual",
        note: why,
        createdById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "loyalty.adjusted",
        entity: { type: "customer", id: customerId },
        after: { delta },
        reason: why,
        requestId: ctx.requestId ?? null,
      });
      return { balance: updated[0]!.balance };
    });
  },
);

/** Spends points as a discount on an open bill. The value comes from the rule, never from the caller. */
export const redeemLoyaltyPoints = defineService(
  "crm.redeemLoyaltyPoints",
  async (ctx: TenantContext, customerId: string, billId: string, points: number): Promise<{ discountPaise: number }> => {
    needManage(ctx);
    if (!can(ctx, "discounts.apply")) throw AppError.forbidden("You do not have permission to give discounts.");
    if (!Number.isInteger(points) || points <= 0) throw AppError.validation("Enter the points to use.", { points: ["Enter the points to use."] });
    return forTenant(ctx, async (tx) => {
      const rules = await readRules(tx, ctx.orgId);
      if (!rules.enabled) throw AppError.rule("Loyalty points are not switched on.");
      if (points < rules.minRedeemPoints) throw AppError.rule(`The least you can use at once is ${rules.minRedeemPoints} points.`);

      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);
      if (bill.status === "paid" || bill.status === "void" || bill.frozenAt) {
        throw AppError.rule("A discount cannot be added to this bill any more.");
      }
      const discount = Math.min(points * rules.pointValuePaise, bill.subtotalPaise);
      if (discount <= 0) throw AppError.rule("There is nothing to take a discount from yet.");
      const usedPoints = Math.min(points, Math.ceil(discount / rules.pointValuePaise));

      const updated = await tx
        .update(orgCustomers)
        .set({ loyaltyBalance: sql`${orgCustomers.loyaltyBalance} - ${usedPoints}`, updatedAt: new Date() })
        .where(and(eq(orgCustomers.id, customerId), sql`${orgCustomers.loyaltyBalance} >= ${usedPoints}`))
        .returning({ id: orgCustomers.id });
      if (updated.length === 0) {
        const [exists] = await tx.select({ id: orgCustomers.id }).from(orgCustomers).where(eq(orgCustomers.id, customerId)).limit(1);
        if (!exists) throw AppError.notFound("Guest not found.");
        throw AppError.rule("The guest does not have that many points.");
      }
      await tx.insert(loyaltyLedgers).values({
        organizationId: ctx.orgId,
        customerId,
        pointsChange: -usedPoints,
        reason: "reward_redeemed",
        referenceType: "bill",
        referenceId: billId,
        createdById: ctx.userId,
      });
      await tx.insert(billAdjustments).values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        billLineId: null,
        type: "amount_discount",
        percentBp: null,
        amountPaise: discount,
        reason: `Loyalty points (${usedPoints})`,
        appliedById: ctx.userId,
        approvedById: null,
      });
      await recalculateBillTx(tx, billId);
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "loyalty.redeemed",
        entity: { type: "customer", id: customerId },
        after: { billId, points: usedPoints, discountPaise: discount },
        requestId: ctx.requestId ?? null,
      });
      return { discountPaise: discount };
    });
  },
);

/* ---------- Coupons ---------- */

export type CouponInput = {
  code: string;
  description?: string;
  type: "percent" | "amount";
  value: number;
  minBillPaise?: number;
  validFrom?: string;
  validTo?: string;
  maxUses?: number;
};
export type CouponView = CouponInput & { id: string; usedCount: number; active: boolean };

export const createCoupon = defineService(
  "crm.createCoupon",
  async (ctx: TenantContext, input: CouponInput): Promise<{ id: string }> => {
    await requireCrm(ctx);
    needAdmin(ctx);
    const code = input.code?.trim().toUpperCase() ?? "";
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) {
      throw AppError.validation("Use 3 to 20 letters, numbers or dashes for the code.", { code: ["Use 3 to 20 letters, numbers or dashes for the code."] });
    }
    if (input.type !== "percent" && input.type !== "amount") throw AppError.validation("Choose a percent or an amount.");
    if (!Number.isInteger(input.value) || input.value <= 0 || (input.type === "percent" && input.value > 10000)) {
      throw AppError.validation("Enter a valid value.", { value: ["Enter a valid value."] });
    }
    for (const d of [input.validFrom, input.validTo]) {
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw AppError.validation("Enter dates as dates.");
    }
    if (input.validFrom && input.validTo && input.validFrom > input.validTo) {
      throw AppError.validation("The end date is before the start date.", { validTo: ["The end date is before the start date."] });
    }
    if (input.maxUses !== undefined && (!Number.isInteger(input.maxUses) || input.maxUses <= 0)) {
      throw AppError.validation("Enter how many times it can be used.", { maxUses: ["Enter how many times it can be used."] });
    }
    return forTenant(ctx, async (tx) => {
      const dup = await tx.select({ id: coupons.id }).from(coupons).where(sql`upper(${coupons.code}) = ${code}`).limit(1);
      if (dup.length > 0) throw AppError.validation("That code is already in use.", { code: ["That code is already in use."] });
      const [row] = await tx
        .insert(coupons)
        .values({
          organizationId: ctx.orgId,
          code,
          description: input.description?.trim() || null,
          type: input.type,
          value: input.value,
          minBillPaise: input.minBillPaise ?? 0,
          validFrom: input.validFrom ?? null,
          validTo: input.validTo ?? null,
          maxUses: input.maxUses ?? null,
        })
        .returning({ id: coupons.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "coupon.created",
        entity: { type: "coupon", id: row.id },
        after: { code, type: input.type, value: input.value },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

export const listCoupons = defineService(
  "crm.listCoupons",
  async (ctx: TenantContext): Promise<CouponView[]> => {
    await requireCrm(ctx);
    needView(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(coupons).orderBy(desc(coupons.createdAt));
      return rows.map((c) => ({
        id: c.id,
        code: c.code,
        description: c.description ?? undefined,
        type: c.type as "percent" | "amount",
        value: c.value,
        minBillPaise: c.minBillPaise,
        validFrom: c.validFrom ?? undefined,
        validTo: c.validTo ?? undefined,
        maxUses: c.maxUses ?? undefined,
        usedCount: c.usedCount,
        active: c.active,
      }));
    });
  },
);

export const setCouponActive = defineService(
  "crm.setCouponActive",
  async (ctx: TenantContext, couponId: string, active: boolean): Promise<void> => {
    await requireCrm(ctx);
    needAdmin(ctx);
    await forTenant(ctx, async (tx) => {
      const updated = await tx.update(coupons).set({ active, updatedAt: new Date() }).where(eq(coupons.id, couponId)).returning({ id: coupons.id });
      if (updated.length === 0) throw AppError.notFound("Coupon not found.");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "coupon.updated",
        entity: { type: "coupon", id: couponId },
        after: { active },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/**
 * Applies a coupon to an open bill. Every limit is checked here: switched on, inside its dates,
 * not used up, the bill big enough, and a bill takes one discount, so a coupon is refused on a bill that
 * already has a manual discount. A used-up count is taken with a guarded update, so two cashiers cannot both
 * use the last one. The redemption records the discount the bill actually took, which is less than the coupon's
 * face value when lines have been comped.
 */
export const applyCouponToBill = defineService(
  "crm.applyCouponToBill",
  async (ctx: TenantContext, billId: string, code: string): Promise<{ discountPaise: number }> => {
    if (!can(ctx, "discounts.apply")) throw AppError.forbidden("You do not have permission to give discounts.");
    const wanted = code?.trim().toUpperCase() ?? "";
    if (!wanted) throw AppError.validation("Enter the coupon code.", { code: ["Enter the coupon code."] });
    return forTenant(ctx, async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);
      if (bill.status === "paid" || bill.status === "void" || bill.frozenAt) {
        throw AppError.rule("A coupon cannot be added to this bill any more.");
      }
      // Work the bill out first, so the minimum-bill check and the discount taken below start from today's numbers.
      await recalculateBillTx(tx, billId);
      const [fresh] = await tx.select().from(bills).where(eq(bills.id, billId)).limit(1);
      if (!fresh) throw AppError.notFound("Bill not found.");
      const discountBefore = fresh.discountPaise;
      const subtotalPaise = fresh.subtotalPaise;
      // The same message for a code that does not exist and one that is not allowed, so codes cannot be guessed.
      const refuse = () => AppError.rule("That coupon cannot be used on this bill.");
      const [coupon] = await tx.select().from(coupons).where(sql`upper(${coupons.code}) = ${wanted}`).for("update");
      if (!coupon || !coupon.active) throw refuse();
      const today = await currentBusinessDate(tx, bill.branchId);
      if ((coupon.validFrom && today < coupon.validFrom) || (coupon.validTo && today > coupon.validTo)) throw refuse();
      if (subtotalPaise < coupon.minBillPaise) {
        throw AppError.rule(`This coupon needs a bill of at least ₹${(coupon.minBillPaise / 100).toFixed(2)}.`);
      }
      const taken = await tx.select({ id: couponRedemptions.id }).from(couponRedemptions).where(eq(couponRedemptions.billId, billId)).limit(1);
      if (taken.length > 0) throw AppError.rule("This bill already has a coupon.");
      // A bill takes one discount (issue #52): only the latest bill-level discount counts, so a second one would silently replace the first.
      const manual = await tx
        .select({ id: billAdjustments.id })
        .from(billAdjustments)
        .where(
          and(
            eq(billAdjustments.billId, billId),
            isNull(billAdjustments.billLineId),
            inArray(billAdjustments.type, ["percent_discount", "amount_discount"]),
          ),
        )
        .limit(1);
      if (manual.length > 0) throw AppError.rule("This bill already has a discount. A bill takes one discount.");

      const used = await tx
        .update(coupons)
        .set({ usedCount: sql`${coupons.usedCount} + 1`, updatedAt: new Date() })
        .where(and(eq(coupons.id, coupon.id), sql`(${coupons.maxUses} is null or ${coupons.usedCount} < ${coupons.maxUses})`))
        .returning({ id: coupons.id });
      if (used.length === 0) throw refuse();

      const discount =
        coupon.type === "percent"
          ? Math.min(Math.round((subtotalPaise * coupon.value) / 10000), subtotalPaise)
          : Math.min(coupon.value, subtotalPaise);
      if (discount <= 0) throw refuse();

      await tx.insert(billAdjustments).values({
        organizationId: bill.organizationId,
        branchId: bill.branchId,
        billId: bill.id,
        billLineId: null,
        type: coupon.type === "percent" ? "percent_discount" : "amount_discount",
        percentBp: coupon.type === "percent" ? coupon.value : null,
        amountPaise: coupon.type === "percent" ? discount : discount,
        reason: `${COUPON_REASON_PREFIX}${coupon.code}`,
        appliedById: ctx.userId,
        approvedById: null,
      });
      await recalculateBillTx(tx, billId);
      // What the coupon really took off the bill, after comps, voids and the lines it can apply to.
      const [after] = await tx.select({ discountPaise: bills.discountPaise }).from(bills).where(eq(bills.id, billId)).limit(1);
      const applied = (after?.discountPaise ?? discountBefore) - discountBefore;
      if (applied <= 0) throw refuse();
      await tx.insert(couponRedemptions).values({
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        couponId: coupon.id,
        billId,
        discountPaise: applied,
        redeemedById: ctx.userId,
      });
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "bill.discount_applied",
        entity: { type: "bill", id: billId },
        after: { coupon: coupon.code, discountPaise: applied },
        requestId: ctx.requestId ?? null,
      });
      return { discountPaise: applied };
    });
  },
);

/**
 * Gives a coupon back when the bill it was used on is voided: the use is taken off the coupon's count and the redemption
 * is removed, so the same code can be used again and the bill no longer shows a coupon. Does nothing for a bill that is
 * not void or has no coupon, so it is safe to repeat.
 */
export const releaseCouponForVoidedBill = defineService(
  "crm.releaseCouponForVoidedBill",
  async (ctx: TenantContext, billId: string): Promise<{ released: boolean }> => {
    if (!can(ctx, "voids.issue")) throw AppError.forbidden("You do not have permission to void bills.");
    return forTenant(ctx, async (tx) => {
      const [bill] = await tx.select().from(bills).where(eq(bills.id, billId)).for("update");
      if (!bill) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, bill.branchId);
      if (bill.status !== "void") return { released: false };
      const [redemption] = await tx.select().from(couponRedemptions).where(eq(couponRedemptions.billId, billId)).limit(1);
      if (!redemption) return { released: false };
      await tx.delete(couponRedemptions).where(eq(couponRedemptions.id, redemption.id));
      await tx
        .update(coupons)
        .set({ usedCount: sql`greatest(${coupons.usedCount} - 1, 0)`, updatedAt: new Date() })
        .where(eq(coupons.id, redemption.couponId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "coupon.released",
        entity: { type: "bill", id: billId },
        after: { couponId: redemption.couponId, discountPaise: redemption.discountPaise },
        requestId: ctx.requestId ?? null,
      });
      return { released: true };
    });
  },
);

/* ---------- Feedback (UX_9.4) ---------- */

/** A guest rates a visit from the receipt link. The link is the proof; one rating per bill. */
export const submitFeedback = defineService(
  "crm.submitFeedback",
  async (receiptToken: string, rating: number, comment?: string): Promise<void> => {
    const payload = readReceiptToken(receiptToken);
    if (!payload) throw AppError.notFound("This link has expired or is not valid.");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw AppError.validation("Choose 1 to 5 stars.", { rating: ["Choose 1 to 5 stars."] });
    }
    const text = comment?.trim().slice(0, 500) || null;
    if (text && /[<>]/.test(text)) throw AppError.validation("Please leave out symbols like < and >.", { comment: ["Please leave out symbols like < and >."] });
    await withScope({ orgId: payload.organizationId, branchIds: [payload.branchId] }, async (tx) => {
      const [bill] = await tx.select({ id: bills.id, status: bills.status, branchId: bills.branchId }).from(bills).where(eq(bills.id, payload.billId)).limit(1);
      if (!bill || bill.status !== "paid") throw AppError.notFound("This link has expired or is not valid.");
      const inserted = await tx
        .insert(guestFeedback)
        .values({ organizationId: payload.organizationId, branchId: bill.branchId, billId: bill.id, rating, comment: text })
        .onConflictDoNothing()
        .returning({ id: guestFeedback.id });
      if (inserted.length === 0) throw AppError.rule("Thank you. You have already rated this visit.");
    });
  },
  { tenantScoped: false },
);

export type FeedbackSummary = { count: number; average: number; recent: { rating: number; comment: string | null; createdAt: Date }[] };

export const getFeedbackSummary = defineService(
  "crm.getFeedbackSummary",
  async (ctx: TenantContext, branchId: string, sinceDays = 30): Promise<FeedbackSummary> => {
    await requireCrm(ctx);
    if (!can(ctx, "customers.view_feedback", { branchId })) {
      throw AppError.forbidden("You do not have permission to see guest feedback.");
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const since = new Date(Date.now() - sinceDays * 86_400_000);
      const where = and(eq(guestFeedback.branchId, branchId), gte(guestFeedback.createdAt, since));
      const [agg] = await tx
        .select({ count: sql<number>`count(*)::int`, avg: sql<string>`coalesce(avg(${guestFeedback.rating}), 0)` })
        .from(guestFeedback)
        .where(where);
      const recent = await tx.select().from(guestFeedback).where(where).orderBy(desc(guestFeedback.createdAt)).limit(20);
      return {
        count: agg?.count ?? 0,
        average: Math.round(Number(agg?.avg ?? 0) * 10) / 10,
        recent: recent.map((r) => ({ rating: r.rating, comment: r.comment, createdAt: r.createdAt })),
      };
    });
  },
);
