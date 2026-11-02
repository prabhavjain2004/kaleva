import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { businessDate } from "@/lib/time";
import { can, canAdminOnly, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { getOrganizationProfile, insertBranchSettings, updateOrganizationProfile } from "@/modules/tenancy";
import { branchSettings } from "@/modules/tenancy/schema";
import { validateGstin } from "./gstin";
import { currentRates, type RateRow } from "./rates";
import { taxRates } from "./schema";

/**
 * Taxes and service charge (PRD_2.6, Tech_2.6). Rates have effective dates and are never edited: a change is a new row.
 * Unreviewed: the defaults below (GST slabs, service charge off, per-line rounding) are proposals until a chartered
 * accountant confirms them (HLD_2.6.2, HLD_6.1.3).
 */
export type TaxRateView = RateRow & { id: string };
export type ServiceChargeView = { branchId: string; enabled: boolean; rateBp: number; taxable: boolean };

function requireTaxAdmin(ctx: TenantContext): void {
  if (!canAdminOnly(ctx, "settings.tax")) {
    throw AppError.forbidden("You do not have access to Billing and tax. Ask an Admin to update your access level.");
  }
}

/** Starts an outlet's service charge from the given values (off when none). It lives on the outlet's settings row. */
export async function insertServiceCharge(tx: Tx, organizationId: string, branchId: string, values?: Omit<ServiceChargeView, "branchId">): Promise<void> {
  await insertBranchSettings(tx, organizationId, branchId);
  if (!values) return;
  await tx
    .update(branchSettings)
    .set({ serviceChargeEnabled: values.enabled, serviceChargeRateBp: values.rateBp, serviceChargeTaxable: values.taxable, updatedAt: new Date() })
    .where(eq(branchSettings.branchId, branchId));
}

export async function copyServiceCharge(tx: Tx, organizationId: string, fromBranchId: string, toBranchId: string): Promise<void> {
  const from = await loadServiceCharge(tx, fromBranchId);
  await insertServiceCharge(tx, organizationId, toBranchId, from);
}

/** The standard GST slabs offered to a registered restaurant. Rates are basis points. */
export const GST_SLABS = [
  { name: "GST 5%", rateBp: 500 },
  { name: "GST 12%", rateBp: 1200 },
  { name: "GST 18%", rateBp: 1800 },
] as const;

export const listTaxRates = defineService("taxes.listTaxRates", async (ctx: TenantContext): Promise<{ history: TaxRateView[]; current: RateRow[] }> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view")) {
    throw AppError.forbidden("You do not have access to Billing and tax. Ask an Admin to update your access level.");
  }
  return forTenant(ctx, async (tx) => {
    const rows = await tx.select().from(taxRates).orderBy(asc(taxRates.name), asc(taxRates.validFrom));
    const history = rows.map((r) => ({ id: r.id, name: r.name, rateBp: r.rateBp, validFrom: r.validFrom }));
    return { history, current: currentRates(history, businessDate(new Date())) };
  });
});

export const taxRateInputSchema = z.object({
  name: z.string().trim().min(2, "Give the rate a name.").max(40),
  ratePercent: z.number().min(0, "Enter a rate of 0 or more.").max(100, "Enter a rate of 100 or less."),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.").optional(),
});

export const addTaxRate = defineService("taxes.addTaxRate", async (ctx: TenantContext, raw: unknown): Promise<TaxRateView> => {
  requireTaxAdmin(ctx);
  const parsed = taxRateInputSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
    throw AppError.validation("Check the highlighted fields.", fields);
  }
  const rateBp = Math.round(parsed.data.ratePercent * 100);
  const validFrom = parsed.data.validFrom ?? businessDate(new Date());
  return forTenant(ctx, async (tx) => {
    const [row] = await tx.insert(taxRates).values({ organizationId: ctx.orgId, name: parsed.data.name, rateBp, validFrom }).returning();
    if (!row) throw new Error("Tax rate insert returned no row");
    await audit(tx, { organizationId: ctx.orgId, actor: { type: "staff", id: ctx.userId }, action: "tax_rate.created", entity: { type: "tax_rate", id: row.id }, after: { name: row.name, rateBp, validFrom }, requestId: ctx.requestId ?? null });
    return { id: row.id, name: row.name, rateBp: row.rateBp, validFrom: row.validFrom };
  });
});

export const taxDetailsSchema = z
  .object({
    gstRegistered: z.boolean(),
    legalName: z.string().trim().max(120).optional(),
    gstin: z.string().trim().max(20).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.gstRegistered) {
      if (!v.legalName) ctx.addIssue({ code: "custom", path: ["legalName"], message: "Enter the legal name on your GST registration." });
      const r = validateGstin(v.gstin ?? "");
      if (!r.ok) ctx.addIssue({ code: "custom", path: ["gstin"], message: r.message });
    }
  });

export type TaxDetails = { gstRegistered: boolean | null; legalName: string | null; gstin: string | null; decided: boolean };

export const getTaxDetails = defineService("taxes.getTaxDetails", async (ctx: TenantContext): Promise<TaxDetails> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view")) throw AppError.forbidden();
  return forTenant(ctx, async (tx) => {
    const p = await getOrganizationProfile(tx, ctx.orgId);
    if (!p) throw AppError.notFound();
    return { gstRegistered: p.gstRegistered, legalName: p.legalName, gstin: p.gstin, decided: p.taxDecisionAt !== null };
  });
});

/**
 * Records the tax decision (registered or not), the legal name and the GSTIN. A registered restaurant gets the standard
 * GST rates if it has none yet. Admin only. Counts as the "tax decision made" item of the go-live checklist.
 */
export const saveTaxDetails = defineService("taxes.saveTaxDetails", async (ctx: TenantContext, raw: unknown): Promise<TaxDetails> => {
  requireTaxAdmin(ctx);
  const parsed = taxDetailsSchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
    throw AppError.validation("Check the highlighted fields.", fields);
  }
  const gst = parsed.data.gstRegistered ? validateGstin(parsed.data.gstin ?? "") : null;
  return forTenant(ctx, async (tx) => {
    const before = await getOrganizationProfile(tx, ctx.orgId);
    if (!before) throw AppError.notFound();
    const patch = {
      gstRegistered: parsed.data.gstRegistered,
      legalName: parsed.data.gstRegistered ? (parsed.data.legalName ?? null) : (parsed.data.legalName || before.legalName),
      gstin: gst && gst.ok ? gst.gstin : null,
      taxDecisionAt: before.taxDecisionAt ?? new Date(),
    };
    await updateOrganizationProfile(tx, ctx.orgId, patch);
    if (parsed.data.gstRegistered) {
      const existing = await tx.select({ id: taxRates.id }).from(taxRates).limit(1);
      if (existing.length === 0) {
        const from = businessDate(new Date());
        await tx.insert(taxRates).values(GST_SLABS.map((s) => ({ organizationId: ctx.orgId, name: s.name, rateBp: s.rateBp, validFrom: from })));
      }
    }
    await audit(tx, {
      organizationId: ctx.orgId,
      actor: { type: "staff", id: ctx.userId },
      action: "tax_details.updated",
      entity: { type: "organization", id: ctx.orgId },
      before: { gstRegistered: before.gstRegistered, legalName: before.legalName, gstin: before.gstin },
      after: { gstRegistered: patch.gstRegistered, legalName: patch.legalName, gstin: patch.gstin },
      requestId: ctx.requestId ?? null,
    });
    return { gstRegistered: patch.gstRegistered, legalName: patch.legalName ?? null, gstin: patch.gstin, decided: true };
  });
});

export const getServiceCharge = defineService("taxes.getServiceCharge", async (ctx: TenantContext, branchId: string): Promise<ServiceChargeView> => {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view", { branchId })) throw AppError.forbidden();
  requireUuid(branchId, "outlet");
  return forTenant(ctx, async (tx) => {
    const [row] = await tx.select().from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
    if (!row) throw AppError.notFound("We could not find that outlet.");
    return { branchId, enabled: row.serviceChargeEnabled, rateBp: row.serviceChargeRateBp, taxable: row.serviceChargeTaxable };
  });
});

export const serviceChargeSchema = z.object({
  enabled: z.boolean(),
  ratePercent: z.number().min(0, "Enter a rate of 0 or more.").max(30, "Service charge is limited to 30%."),
  taxable: z.boolean(),
});

export const saveServiceCharge = defineService("taxes.saveServiceCharge", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<ServiceChargeView> => {
  requireTaxAdmin(ctx);
  const parsed = serviceChargeSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the rate and try again.", { ratePercent: parsed.error.issues.map((i) => i.message) });
  const rateBp = Math.round(parsed.data.ratePercent * 100);
  requireUuid(branchId, "outlet");
  return forTenant(ctx, async (tx) => {
    const [before] = await tx.select().from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
    if (!before) throw AppError.notFound("We could not find that outlet.");
    await tx.update(branchSettings).set({ serviceChargeEnabled: parsed.data.enabled, serviceChargeRateBp: rateBp, serviceChargeTaxable: parsed.data.taxable, updatedAt: new Date() }).where(eq(branchSettings.branchId, branchId));
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "service_charge.updated", entity: { type: "branch", id: branchId }, before: { enabled: before.serviceChargeEnabled, rateBp: before.serviceChargeRateBp, taxable: before.serviceChargeTaxable }, after: { enabled: parsed.data.enabled, rateBp, taxable: parsed.data.taxable }, requestId: ctx.requestId ?? null });
    return { branchId, enabled: parsed.data.enabled, rateBp, taxable: parsed.data.taxable };
  });
});

/** Rate names the organisation has defined, for pickers and for checking a menu item's tax rate (Tech_3.1.1). */
export async function listTaxRateNames(tx: Tx): Promise<string[]> {
  const rows = await tx.selectDistinct({ name: taxRates.name }).from(taxRates).orderBy(asc(taxRates.name));
  return rows.map((r) => r.name);
}

/** Every dated rate row of the organisation, for resolving the rate in force on a date (Tech_2.6.1). */
export async function loadRateRows(tx: Tx): Promise<RateRow[]> {
  const rows = await tx.select().from(taxRates).orderBy(asc(taxRates.name), asc(taxRates.validFrom));
  return rows.map((r) => ({ name: r.name, rateBp: r.rateBp, validFrom: r.validFrom }));
}

/** The outlet's service charge inside an existing transaction. A missing row means no charge (Tech_2.6.3). */
export async function loadServiceCharge(tx: Tx, branchId: string): Promise<{ enabled: boolean; rateBp: number; taxable: boolean }> {
  const [row] = await tx.select().from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
  return row ? { enabled: row.serviceChargeEnabled, rateBp: row.serviceChargeRateBp, taxable: row.serviceChargeTaxable } : { enabled: false, rateBp: 0, taxable: false };
}
