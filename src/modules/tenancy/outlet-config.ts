import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";
import { businessDate, DEFAULT_CUTOFF, DEFAULT_TIMEZONE } from "@/lib/time";
import { branchHours, branchSettings, branches, organizations } from "./schema";
import type { HoursInterval } from "./hours";

/**
 * Transaction-level helpers for an outlet's own configuration: its details, its settings and its opening hours.
 * The access-checked services that use them live in the outlets module. Rows are scoped by row-level security
 * to the organisation of the transaction.
 */
export type BranchDetails = {
  id: string;
  name: string;
  timezone: string;
  businessDayCutoff: string;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  status: "active" | "archived";
};

export type BranchSettingsValues = {
  orderConfirmationRequired: boolean;
  confirmationTimeoutMinutes: number;
  pricesIncludeTax: boolean;
  staleSessionAlertHours: number;
  orderingEnabled: boolean;
};

export const DEFAULT_BRANCH_SETTINGS: BranchSettingsValues = {
  orderConfirmationRequired: true,
  confirmationTimeoutMinutes: 5,
  pricesIncludeTax: false,
  staleSessionAlertHours: 4,
  orderingEnabled: true,
};

function toDetails(r: typeof branches.$inferSelect): BranchDetails {
  return {
    id: r.id,
    name: r.name,
    timezone: r.timezone,
    businessDayCutoff: r.businessDayCutoff,
    addressLine1: r.addressLine1,
    addressLine2: r.addressLine2,
    city: r.city,
    state: r.state,
    postalCode: r.postalCode,
    status: r.status as "active" | "archived",
  };
}

/** Refuses an outlet id that is not visible to the caller, so a service never writes against another restaurant's outlet. */
export async function assertBranchVisible(tx: Tx, branchId: string): Promise<void> {
  if (!isUuid(branchId)) throw AppError.notFound("We could not find that outlet.");
  const [row] = await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!row) throw AppError.notFound("We could not find that outlet.");
}

export async function getBranchDetails(tx: Tx, branchId: string): Promise<BranchDetails | null> {
  if (!isUuid(branchId)) return null;
  const [row] = await tx.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  return row ? toDetails(row) : null;
}

/**
 * The business date (YYYY-MM-DD) an instant belongs to for an outlet: its own time zone and its
 * day cut-off. Everything that stamps a business date uses this, so an order, its payment and its
 * refund always land on the same day (Tech_7.1.3).
 */
export async function currentBusinessDate(tx: Tx, branchId: string, at: Date = new Date()): Promise<string> {
  const details = await getBranchDetails(tx, branchId);
  return businessDate(at, details?.timezone ?? DEFAULT_TIMEZONE, details?.businessDayCutoff ?? DEFAULT_CUTOFF);
}

export async function listBranchDetails(tx: Tx): Promise<BranchDetails[]> {
  const rows = await tx.select().from(branches).where(eq(branches.status, "active")).orderBy(branches.createdAt);
  return rows.map(toDetails);
}

export async function updateBranchDetails(
  tx: Tx,
  branchId: string,
  patch: Partial<Omit<BranchDetails, "id" | "status">>,
): Promise<void> {
  await tx.update(branches).set({ ...patch, updatedAt: new Date() }).where(eq(branches.id, branchId));
}

/** Creates the settings row for a new outlet with the defaults, or with values copied from another outlet. */
export async function insertBranchSettings(
  tx: Tx,
  organizationId: string,
  branchId: string,
  values: BranchSettingsValues = DEFAULT_BRANCH_SETTINGS,
): Promise<void> {
  await tx.insert(branchSettings).values({ branchId, organizationId, ...values }).onConflictDoNothing();
}

export async function getBranchSettingsValues(tx: Tx, branchId: string): Promise<BranchSettingsValues | null> {
  if (!isUuid(branchId)) return null;
  const [row] = await tx.select().from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
  if (!row) return null;
  return {
    orderConfirmationRequired: row.orderConfirmationRequired,
    confirmationTimeoutMinutes: row.confirmationTimeoutMinutes,
    pricesIncludeTax: row.pricesIncludeTax,
    staleSessionAlertHours: row.staleSessionAlertHours,
    orderingEnabled: row.orderingEnabled,
  };
}

export async function updateBranchSettingsValues(
  tx: Tx,
  branchId: string,
  patch: Partial<BranchSettingsValues>,
): Promise<void> {
  await tx.update(branchSettings).set({ ...patch, updatedAt: new Date() }).where(eq(branchSettings.branchId, branchId));
}

export async function listHours(tx: Tx, branchId: string): Promise<HoursInterval[]> {
  const rows = await tx
    .select()
    .from(branchHours)
    .where(eq(branchHours.branchId, branchId))
    .orderBy(branchHours.weekday, branchHours.opensAt);
  return rows.map((r) => ({ weekday: r.weekday, opensAt: r.opensAt, closesAt: r.closesAt }));
}

export async function replaceHours(
  tx: Tx,
  organizationId: string,
  branchId: string,
  intervals: readonly HoursInterval[],
): Promise<void> {
  await tx.delete(branchHours).where(and(eq(branchHours.branchId, branchId), eq(branchHours.organizationId, organizationId)));
  if (intervals.length > 0) {
    await tx
      .insert(branchHours)
      .values(intervals.map((i) => ({ organizationId, branchId, weekday: i.weekday, opensAt: i.opensAt, closesAt: i.closesAt })));
  }
}

export async function setOutletMode(tx: Tx, organizationId: string, mode: "single" | "multi"): Promise<void> {
  await tx.update(organizations).set({ outletMode: mode, updatedAt: new Date() }).where(eq(organizations.id, organizationId));
}

export type OrganizationProfile = {
  id: string;
  name: string;
  outletMode: "single" | "multi";
  venueType: string | null;
  outletBand: string | null;
  menuSameness: string | null;
  prepStyle: string | null;
  teamSize: string | null;
  gstRegistered: boolean | null;
  menuStart: string | null;
  legalName: string | null;
  gstin: string | null;
  taxDecisionAt: Date | null;
};

export async function getOrganizationProfile(tx: Tx, organizationId: string): Promise<OrganizationProfile | null> {
  const [r] = await tx.select().from(organizations).where(eq(organizations.id, organizationId)).limit(1);
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    outletMode: r.outletMode as "single" | "multi",
    venueType: r.venueType,
    outletBand: r.outletBand,
    menuSameness: r.menuSameness,
    prepStyle: r.prepStyle,
    teamSize: r.teamSize,
    gstRegistered: r.gstRegistered,
    menuStart: r.menuStart,
    legalName: r.legalName,
    gstin: r.gstin,
    taxDecisionAt: r.taxDecisionAt,
  };
}

export async function updateOrganizationProfile(
  tx: Tx,
  organizationId: string,
  patch: Partial<Omit<OrganizationProfile, "id">>,
): Promise<void> {
  await tx.update(organizations).set({ ...patch, updatedAt: new Date() }).where(eq(organizations.id, organizationId));
}

export async function countOutlets(tx: Tx): Promise<number> {
  const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(branches).where(eq(branches.status, "active"));
  return row?.n ?? 0;
}

export async function countHourIntervals(tx: Tx): Promise<number> {
  const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(branchHours);
  return row?.n ?? 0;
}
