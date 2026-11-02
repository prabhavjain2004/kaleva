import { eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { isUuid } from "@/lib/id";
import { addDays, businessDate, DEFAULT_CUTOFF, DEFAULT_TIMEZONE, localDate } from "@/lib/time";
import { branchSettings, branches, organizations } from "./schema";
import { isOpenNow, type HoursInterval, type OpenSchedule, type SpecialDay } from "./hours";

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

/** The outlet's weekly hours, in weekday and opening order. */
export async function listHours(tx: Tx, branchId: string): Promise<HoursInterval[]> {
  const [row] = await tx.select({ hours: branchSettings.weeklyHours }).from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
  return [...(row?.hours ?? [])]
    .map((h) => ({ weekday: h.weekday, opensAt: h.opensAt, closesAt: h.closesAt }))
    .sort((a, b) => a.weekday - b.weekday || a.opensAt.localeCompare(b.opensAt));
}

/** Replaces the weekly hours. The caller has already checked them (`validateHours`). */
export async function replaceHours(
  tx: Tx,
  organizationId: string,
  branchId: string,
  intervals: readonly HoursInterval[],
): Promise<void> {
  await insertBranchSettings(tx, organizationId, branchId);
  const weeklyHours = intervals.map((i) => ({ weekday: i.weekday, opensAt: i.opensAt, closesAt: i.closesAt }));
  await tx.update(branchSettings).set({ weeklyHours, updatedAt: new Date() }).where(eq(branchSettings.branchId, branchId));
}

async function lockSpecialHours(tx: Tx, organizationId: string, branchId: string): Promise<SpecialDay[]> {
  await insertBranchSettings(tx, organizationId, branchId);
  const [row] = await tx
    .select({ days: branchSettings.specialHours })
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId))
    .for("update")
    .limit(1);
  return (row?.days ?? []).map((d) => ({ date: d.date, closed: d.closed, opensAt: d.opensAt, closesAt: d.closesAt, note: d.note }));
}

/** Special hours from a date onwards, soonest first. */
export async function listSpecialHours(tx: Tx, branchId: string, fromDate = "0000-01-01"): Promise<SpecialDay[]> {
  const [row] = await tx.select({ days: branchSettings.specialHours }).from(branchSettings).where(eq(branchSettings.branchId, branchId)).limit(1);
  return (row?.days ?? [])
    .filter((d) => d.date >= fromDate)
    .map((d) => ({ date: d.date, closed: d.closed, opensAt: d.opensAt, closesAt: d.closesAt, note: d.note }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** One entry per outlet and date: saving a date again replaces what was there. */
export async function upsertSpecialHours(tx: Tx, organizationId: string, branchId: string, day: SpecialDay): Promise<void> {
  const days = await lockSpecialHours(tx, organizationId, branchId);
  const entry = { date: day.date, closed: day.closed, opensAt: day.closed ? null : day.opensAt, closesAt: day.closed ? null : day.closesAt, note: day.note };
  const specialHours = [...days.filter((d) => d.date !== day.date), entry].sort((a, b) => a.date.localeCompare(b.date));
  await tx.update(branchSettings).set({ specialHours, updatedAt: new Date() }).where(eq(branchSettings.branchId, branchId));
}

export async function deleteSpecialHours(tx: Tx, branchId: string, date: string): Promise<boolean> {
  const [row] = await tx
    .select({ days: branchSettings.specialHours, organizationId: branchSettings.organizationId })
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId))
    .for("update")
    .limit(1);
  if (!row || !row.days.some((d) => d.date === date)) return false;
  await tx
    .update(branchSettings)
    .set({ specialHours: row.days.filter((d) => d.date !== date), updatedAt: new Date() })
    .where(eq(branchSettings.branchId, branchId));
  return true;
}

export async function getOpenOverride(tx: Tx, branchId: string): Promise<{ on: boolean; since: Date | null }> {
  if (!isUuid(branchId)) return { on: false, since: null };
  const [row] = await tx
    .select({ on: branchSettings.openOverride, since: branchSettings.openOverrideSince })
    .from(branchSettings)
    .where(eq(branchSettings.branchId, branchId))
    .limit(1);
  return row ?? { on: false, since: null };
}

export async function setOpenOverride(tx: Tx, branchId: string, on: boolean): Promise<void> {
  await tx
    .update(branchSettings)
    .set({ openOverride: on, openOverrideSince: on ? new Date() : null, updatedAt: new Date() })
    .where(eq(branchSettings.branchId, branchId));
}

/** Weekly hours, special hours from yesterday on, and the "Open now" switch: all an open-or-closed answer needs. */
export async function loadOpenSchedule(tx: Tx, branchId: string, timezone: string, now: Date): Promise<OpenSchedule> {
  const [weekly, override, special] = await Promise.all([
    listHours(tx, branchId),
    getOpenOverride(tx, branchId),
    // Yesterday's entry still matters before dawn, when a late shift runs past midnight.
    listSpecialHours(tx, branchId, addDays(localDate(now, timezone), -1)),
  ]);
  return { weekly, special, forceOpen: override.on };
}

/** Whether an outlet is open at an instant. The one answer the public page, ordering and the orders inbox all use. */
export async function isBranchOpen(tx: Tx, branchId: string, timezone: string, now: Date): Promise<boolean> {
  return isOpenNow(await loadOpenSchedule(tx, branchId, timezone, now), now, timezone);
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
  serviceStyle: string | null;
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
    serviceStyle: r.serviceStyle,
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
  const [row] = await tx.select({ n: sql<number>`coalesce(sum(jsonb_array_length(${branchSettings.weeklyHours})), 0)::int` }).from(branchSettings);
  return row?.n ?? 0;
}
