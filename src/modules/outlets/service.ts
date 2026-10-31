import { z } from "zod";
import type { Tx } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { matchIndianState } from "@/lib/indian-states";
import { isValidTimezone, localDate } from "@/lib/time";
import { can, canAdminOnly, forTenant, reachableBranchIds, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { ensureOutletHandle } from "@/modules/publicpage";
import { copyStations, insertDefaultStation } from "@/modules/stations";
import { copyServiceCharge, insertServiceCharge } from "@/modules/taxes";
import { checkLimit } from "@/modules/subscriptions";
import {
  createBranchRow,
  deleteSpecialHours,
  getBranchDetails,
  getBranchSettingsValues,
  getOpenOverride,
  insertBranchSettings,
  isOpenNow,
  listBranchDetails,
  listHours,
  listSpecialHours,
  loadOpenSchedule,
  replaceHours,
  setOpenOverride,
  setOutletMode,
  assertBranchVisible,
  updateBranchDetails,
  updateBranchSettingsValues,
  upsertSpecialHours,
  validateHours,
  validateSpecialDay,
  type BranchDetails,
  type BranchSettingsValues,
  type HoursInterval,
  type SpecialDay,
} from "@/modules/tenancy";

/**
 * Outlet settings (PRD_2.2, Tech_2.2). Two settings are Admin-only and audited with the old and new value: "Staff confirm
 * orders" and whether menu prices include tax. Both affect new orders only (the order stores a snapshot, Tech_2.2.3).
 */
export type OutletSettingsView = {
  details: BranchDetails;
  settings: BranchSettingsValues;
  hours: HoursInterval[];
  /** Special hours from today on, soonest first. */
  special: SpecialDay[];
  /** The "Open now" switch, and whether the outlet counts as open this minute. */
  openNow: OpenNowState;
  /** Orders waiting for confirmation right now. Shown when an Admin turns confirmation off (UX_2.2.2). */
  waitingOrders: number;
};

/**
 * Phase 5 registers the real counter. Until orders exist nothing can be waiting, so the default answers zero.
 */
type WaitingCounter = (tx: Tx, branchId: string) => Promise<number>;
let waitingOrdersCounter: WaitingCounter = async () => 0;
export function registerWaitingOrdersCounter(fn: WaitingCounter): void {
  waitingOrdersCounter = fn;
}

/**
 * Orders registers the real confirmer too. Turning confirmation off confirms whatever is still waiting, in the same
 * transaction, so no order is left with nobody to confirm it. Returns how many orders it confirmed.
 */
type WaitingConfirmer = (tx: Tx, branchId: string, actorId: string) => Promise<number>;
let waitingOrdersConfirmer: WaitingConfirmer = async () => 0;
export function registerWaitingOrdersConfirmer(fn: WaitingConfirmer): void {
  waitingOrdersConfirmer = fn;
}

function requireView(ctx: TenantContext, branchId: string): void {
  if (ctx.kind !== "admin" && !can(ctx, "settings.view", { branchId })) {
    throw AppError.forbidden("You do not have access to Settings. Ask an Admin to update your access level.");
  }
}

function requireManage(ctx: TenantContext, branchId: string): void {
  if (ctx.kind !== "admin" && !can(ctx, "settings.manage", { branchId })) {
    throw AppError.forbidden("You do not have access to Settings. Ask an Admin to update your access level.");
  }
}

function fieldsFrom(error: z.ZodError): Record<string, string[]> {
  const fields: Record<string, string[]> = {};
  for (const i of error.issues) (fields[i.path.join(".") || "_"] ??= []).push(i.message);
  return fields;
}

/**
 * The ordering settings an order must remember (Tech_2.2.3): whether staff confirmation applied and whether prices included
 * tax at the moment it was placed. Later changes to a setting then affect new orders only. Orders (Phase 4) store this value.
 */
export type OrderSettingsSnapshot = {
  orderConfirmationRequired: boolean;
  confirmationTimeoutMinutes: number;
  pricesIncludeTax: boolean;
};

export async function snapshotOrderSettings(tx: Tx, branchId: string): Promise<OrderSettingsSnapshot> {
  const values = await getBranchSettingsValues(tx, branchId);
  if (!values) throw AppError.notFound("We could not find that outlet.");
  return {
    orderConfirmationRequired: values.orderConfirmationRequired,
    confirmationTimeoutMinutes: values.confirmationTimeoutMinutes,
    pricesIncludeTax: values.pricesIncludeTax,
  };
}

export const listOutlets = defineService("outlets.listOutlets", async (ctx: TenantContext): Promise<BranchDetails[]> => {
  return forTenant(ctx, async (tx) => {
    const all = await listBranchDetails(tx);
    const reach = reachableBranchIds(ctx);
    return reach === "*" ? all : all.filter((b) => reach.includes(b.id));
  });
});

export const getOutletSettings = defineService("outlets.getOutletSettings", async (ctx: TenantContext, branchId: string): Promise<OutletSettingsView> => {
  requireView(ctx, branchId);
  return forTenant(ctx, async (tx) => {
    const now = new Date();
    const [details, settings, hours, waitingOrders] = await Promise.all([
      getBranchDetails(tx, branchId),
      getBranchSettingsValues(tx, branchId),
      listHours(tx, branchId),
      waitingOrdersCounter(tx, branchId),
    ]);
    if (!details || !settings) throw AppError.notFound("We could not find that outlet.");
    const [special, openNow] = await Promise.all([
      listSpecialHours(tx, branchId, localDate(now, details.timezone)),
      readOpenNow(tx, branchId, details.timezone, now),
    ]);
    return { details, settings, hours, special, openNow, waitingOrders };
  });
});

/* ---------- Special hours and the Open now switch ---------- */

export type OpenNowState = {
  /** The switch. While on, guests can order whatever the hours say. */
  on: boolean;
  since: Date | null;
  /** Whether guests can order from the hours side this minute, with the switch and special hours counted. */
  open: boolean;
  /** The outlet's time zone, for showing when the switch was turned on. */
  timezone: string;
};

async function readOpenNow(tx: Tx, branchId: string, timezone: string, now: Date): Promise<OpenNowState> {
  const schedule = await loadOpenSchedule(tx, branchId, timezone, now);
  const override = await getOpenOverride(tx, branchId);
  return { on: override.on, since: override.since, open: isOpenNow(schedule, now, timezone), timezone };
}

/**
 * Whether guests can order right now at each of the given outlets, for the Business view. An outlet is left out when the
 * person may not see its reports. The Open now switch counts as open.
 */
export const getOutletOpenStates = defineService(
  "outlets.getOutletOpenStates",
  async (ctx: TenantContext, branchIds: string[]): Promise<Record<string, boolean>> => {
    return forTenant(ctx, async (tx) => {
      const now = new Date();
      const states: Record<string, boolean> = {};
      for (const id of branchIds) {
        if (!can(ctx, "reports.view", { branchId: id })) continue;
        const details = await getBranchDetails(tx, id);
        if (!details) continue;
        const state = await readOpenNow(tx, id, details.timezone, now);
        states[id] = state.on || state.open;
      }
      return states;
    });
  },
);

/** Admins, and anyone whose access level allows changing opening hours or settings, at this outlet. */
export function canChangeHours(ctx: TenantContext, branchId: string): boolean {
  return ctx.kind === "admin" || can(ctx, "settings.hours", { branchId }) || can(ctx, "settings.manage", { branchId });
}

function requireHours(ctx: TenantContext, branchId: string): void {
  if (!canChangeHours(ctx, branchId)) {
    throw AppError.forbidden("You do not have access to change opening hours. Ask an Admin to update your access level.");
  }
}

const MAX_SPECIAL_DAYS = 200;

export const specialHoursSchema = z.object({
  date: z.string(),
  closed: z.boolean(),
  opensAt: z.string().nullable().optional(),
  closesAt: z.string().nullable().optional(),
  note: z.string().trim().max(80, "Keep the note to 80 characters.").nullable().optional(),
});

/** The state behind the Open now button: the switch, and whether the outlet counts as open. For people who may change it. */
export const getOpenNowState = defineService("outlets.getOpenNowState", async (ctx: TenantContext, branchId: string): Promise<OpenNowState> => {
  requireHours(ctx, branchId);
  return forTenant(ctx, async (tx) => {
    const details = await getBranchDetails(tx, branchId);
    if (!details) throw AppError.notFound("We could not find that outlet.");
    return readOpenNow(tx, branchId, details.timezone, new Date());
  });
});

/**
 * Special hours for one date, such as a festive night. They replace the weekly hours on that date, and saving the same date
 * again replaces them. Today or a later date only, in the outlet's time zone.
 */
export const saveSpecialHours = defineService("outlets.saveSpecialHours", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<void> => {
  requireHours(ctx, branchId);
  const parsed = specialHoursSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields.", fieldsFrom(parsed.error));
  const day: SpecialDay = {
    date: parsed.data.date,
    closed: parsed.data.closed,
    opensAt: parsed.data.closed ? null : (parsed.data.opensAt ?? null),
    closesAt: parsed.data.closed ? null : (parsed.data.closesAt ?? null),
    note: parsed.data.note ? parsed.data.note : null,
  };
  const problem = validateSpecialDay(day);
  if (problem) throw AppError.validation(problem, { date: [problem] });
  await forTenant(ctx, async (tx) => {
    const details = await getBranchDetails(tx, branchId);
    if (!details) throw AppError.notFound("We could not find that outlet.");
    if (day.date < localDate(new Date(), details.timezone)) {
      throw AppError.validation("Choose today or a later date.", { date: ["Choose today or a later date."] });
    }
    const existing = await listSpecialHours(tx, branchId);
    const before = existing.find((s) => s.date === day.date) ?? null;
    if (!before && existing.length >= MAX_SPECIAL_DAYS) {
      throw AppError.rule("You have a lot of special dates. Remove the ones that have passed before adding more.");
    }
    await upsertSpecialHours(tx, ctx.orgId, branchId, day);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_hours.special_saved", entity: { type: "branch", id: branchId }, before: before ? { ...before } : {}, after: { ...day }, requestId: ctx.requestId ?? null });
  });
});

export const removeSpecialHours = defineService("outlets.removeSpecialHours", async (ctx: TenantContext, branchId: string, date: string): Promise<void> => {
  requireHours(ctx, branchId);
  await forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const removed = await deleteSpecialHours(tx, branchId, date);
    if (!removed) return;
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_hours.special_removed", entity: { type: "branch", id: branchId }, before: { date }, after: {}, requestId: ctx.requestId ?? null });
  });
});

/**
 * The Open now switch. While it is on the outlet counts as open, ahead of special hours and weekly hours, until someone turns it
 * off. It does not override "Accept new orders from guests": an outlet paused there stays paused.
 */
export const setOpenNow = defineService("outlets.setOpenNow", async (ctx: TenantContext, branchId: string, on: boolean): Promise<{ changed: boolean }> => {
  requireHours(ctx, branchId);
  return forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const before = await getOpenOverride(tx, branchId);
    if (before.on === on) return { changed: false };
    await setOpenOverride(tx, branchId, on);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_hours.open_now_changed", entity: { type: "branch", id: branchId }, before: { openNow: before.on }, after: { openNow: on }, requestId: ctx.requestId ?? null });
    return { changed: true };
  });
});

/**
 * Whether new orders wait for staff confirmation at an outlet. The orders inbox needs only this one
 * answer, so people who work the orders can read it without the right to see all the settings.
 */
export const getOrderConfirmationMode = defineService(
  "outlets.getOrderConfirmationMode",
  async (ctx: TenantContext, branchId: string): Promise<{ orderConfirmationRequired: boolean }> => {
    const allowed =
      ctx.kind === "admin" ||
      can(ctx, "orders.view", { branchId }) ||
      can(ctx, "orders.confirm", { branchId }) ||
      can(ctx, "settings.view", { branchId });
    if (!allowed) throw AppError.forbidden("You do not have access to Orders. Ask an Admin to update your access level.");
    return forTenant(ctx, async (tx) => {
      const values = await getBranchSettingsValues(tx, branchId);
      if (!values) throw AppError.notFound("We could not find that outlet.");
      return { orderConfirmationRequired: values.orderConfirmationRequired };
    });
  },
);

export const orderingSettingsSchema = z.object({
  orderConfirmationRequired: z.boolean(),
  confirmationTimeoutMinutes: z.number().int().min(1, "Choose at least 1 minute.").max(120, "Choose 120 minutes or fewer."),
  orderingEnabled: z.boolean(),
  staleSessionAlertHours: z.number().int().min(1, "Choose at least 1 hour.").max(48, "Choose 48 hours or fewer."),
});

function changed<T extends Record<string, unknown>>(before: T, after: Partial<T>): { before: Partial<T>; after: Partial<T> } {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) {
    if (before[k] !== after[k]) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a };
}

/**
 * The Ordering section. Admins only. When confirmation is switched off, orders still waiting are confirmed and sent to the
 * kitchen in the same step. Returns how many were waiting and how many were confirmed.
 */
export const saveOrderingSettings = defineService(
  "outlets.saveOrderingSettings",
  async (ctx: TenantContext, branchId: string, raw: unknown): Promise<{ waitingOrders: number; confirmedOrders: number; changed: boolean }> => {
    if (!canAdminOnly(ctx, "settings.ordering")) throw AppError.forbidden("Only Admins can change this.");
    const parsed = orderingSettingsSchema.safeParse(raw);
    if (!parsed.success) throw AppError.validation("Check the highlighted fields.", fieldsFrom(parsed.error));
    return forTenant(ctx, async (tx) => {
      const before = await getBranchSettingsValues(tx, branchId);
      if (!before) throw AppError.notFound("We could not find that outlet.");
      const diff = changed(before as unknown as Record<string, unknown>, parsed.data);
      if (Object.keys(diff.after).length === 0) return { waitingOrders: 0, confirmedOrders: 0, changed: false };
      const turnedOff = before.orderConfirmationRequired && !parsed.data.orderConfirmationRequired;
      const waitingOrders = turnedOff ? await waitingOrdersCounter(tx, branchId) : 0;
      await updateBranchSettingsValues(tx, branchId, parsed.data);
      const confirmedOrders = turnedOff ? await waitingOrdersConfirmer(tx, branchId, ctx.userId) : 0;
      await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_settings.updated", entity: { type: "branch", id: branchId }, before: diff.before, after: confirmedOrders > 0 ? { ...diff.after, ordersConfirmed: confirmedOrders } : diff.after, requestId: ctx.requestId ?? null });
      return { waitingOrders, confirmedOrders, changed: true };
    });
  },
);

/** "Menu prices include tax" or "exclude tax". Admins only, audited. Menu prices are not recalculated. */
export const saveTaxMode = defineService("outlets.saveTaxMode", async (ctx: TenantContext, branchId: string, pricesIncludeTax: boolean): Promise<void> => {
  if (!canAdminOnly(ctx, "settings.tax")) throw AppError.forbidden("Only Admins can change this.");
  await forTenant(ctx, async (tx) => {
    const before = await getBranchSettingsValues(tx, branchId);
    if (!before) throw AppError.notFound("We could not find that outlet.");
    if (before.pricesIncludeTax === pricesIncludeTax) return;
    await updateBranchSettingsValues(tx, branchId, { pricesIncludeTax });
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_settings.updated", entity: { type: "branch", id: branchId }, before: { pricesIncludeTax: before.pricesIncludeTax }, after: { pricesIncludeTax }, requestId: ctx.requestId ?? null });
  });
});

export const outletDetailsSchema = z.object({
  name: z.string().trim().min(2, "Give the outlet a name.").max(80),
  timezone: z.string().refine(isValidTimezone, "Choose a time zone from the list."),
  businessDayCutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 04:00."),
  addressLine1: z.string().trim().max(120).nullable().optional(),
  addressLine2: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(60).nullable().optional(),
  state: z
    .string()
    .trim()
    .max(60)
    .refine((v) => v === "" || matchIndianState(v) !== null, "Choose a state from the list.")
    .transform((v) => matchIndianState(v) ?? v)
    .nullable()
    .optional(),
  postalCode: z.string().trim().max(12).nullable().optional(),
});

export const saveOutletDetails = defineService("outlets.saveOutletDetails", async (ctx: TenantContext, branchId: string, raw: unknown): Promise<void> => {
  requireManage(ctx, branchId);
  const parsed = outletDetailsSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields.", fieldsFrom(parsed.error));
  await forTenant(ctx, async (tx) => {
    const before = await getBranchDetails(tx, branchId);
    if (!before) throw AppError.notFound("We could not find that outlet.");
    // A field that is left out keeps its stored value; a field sent empty is cleared.
    const patch = {
      ...parsed.data,
      addressLine1: parsed.data.addressLine1 === undefined ? before.addressLine1 : parsed.data.addressLine1,
      addressLine2: parsed.data.addressLine2 === undefined ? before.addressLine2 : parsed.data.addressLine2,
      city: parsed.data.city === undefined ? before.city : parsed.data.city,
      state: parsed.data.state === undefined ? before.state : parsed.data.state,
      postalCode: parsed.data.postalCode === undefined ? before.postalCode : parsed.data.postalCode,
    };
    const diff = changed(before as unknown as Record<string, unknown>, patch);
    if (Object.keys(diff.after).length === 0) return;
    await updateBranchDetails(tx, branchId, patch);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_settings.updated", entity: { type: "branch", id: branchId }, before: diff.before, after: diff.after, requestId: ctx.requestId ?? null });
  });
});

export const saveHours = defineService("outlets.saveHours", async (ctx: TenantContext, branchId: string, intervals: HoursInterval[]): Promise<void> => {
  requireManage(ctx, branchId);
  const problems = validateHours(intervals);
  if (problems.length > 0) {
    throw AppError.validation(problems[0]?.message ?? "Check the opening times.", { hours: problems.map((p) => p.message) });
  }
  await forTenant(ctx, async (tx) => {
    await assertBranchVisible(tx, branchId);
    const before = await listHours(tx, branchId);
    await replaceHours(tx, ctx.orgId, branchId, intervals);
    await audit(tx, { organizationId: ctx.orgId, branchId, actor: { type: "staff", id: ctx.userId }, action: "branch_hours.updated", entity: { type: "branch", id: branchId }, before: { intervals: before.length }, after: { intervals: intervals.length }, requestId: ctx.requestId ?? null });
  });
});

/**
 * Creates the configuration a new outlet needs: settings, a default counter, a service-charge row and an address name.
 * Used by organisation creation and by "Add another outlet".
 */
export async function setUpNewOutlet(
  tx: Tx,
  organizationId: string,
  branch: { id: string; name: string },
  copyFrom?: { branchId: string },
): Promise<void> {
  if (copyFrom) {
    const settings = await getBranchSettingsValues(tx, copyFrom.branchId);
    await insertBranchSettings(tx, organizationId, branch.id, settings ?? undefined);
    await replaceHours(tx, organizationId, branch.id, await listHours(tx, copyFrom.branchId));
    const copied = await copyStations(tx, organizationId, copyFrom.branchId, branch.id);
    if (copied === 0) await insertDefaultStation(tx, organizationId, branch.id);
    await copyServiceCharge(tx, organizationId, copyFrom.branchId, branch.id);
  } else {
    await insertBranchSettings(tx, organizationId, branch.id);
    await insertDefaultStation(tx, organizationId, branch.id);
    await insertServiceCharge(tx, organizationId, branch.id);
  }
  await ensureOutletHandle(tx, organizationId, branch.id, branch.name);
}

export const addOutletSchema = z.object({
  name: z.string().trim().min(2, "Give the outlet a name.").max(80),
  copyFromBranchId: z.uuid().optional(),
});

/** "Add another outlet": copies settings, hours, counters and the service charge from a chosen outlet, and switches the restaurant to multi-outlet mode. */
export const addOutlet = defineService("outlets.addOutlet", async (ctx: TenantContext, raw: unknown): Promise<{ branchId: string }> => {
  if (ctx.kind !== "admin") throw AppError.forbidden("Only Admins can add an outlet.");
  await checkLimit(ctx, "outlets");
  const parsed = addOutletSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the highlighted fields.", fieldsFrom(parsed.error));
  return forTenant(ctx, async (tx) => {
    let timezone: string | undefined;
    let cutoff: string | undefined;
    if (parsed.data.copyFromBranchId) {
      const source = await getBranchDetails(tx, parsed.data.copyFromBranchId);
      if (!source) throw AppError.notFound("We could not find the outlet to copy from.");
      timezone = source.timezone;
      cutoff = source.businessDayCutoff;
    }
    const branch = await createBranchRow(tx, { organizationId: ctx.orgId, name: parsed.data.name, ...(timezone ? { timezone } : {}), ...(cutoff ? { businessDayCutoff: cutoff } : {}) });
    await setUpNewOutlet(tx, ctx.orgId, { id: branch.id, name: parsed.data.name }, parsed.data.copyFromBranchId ? { branchId: parsed.data.copyFromBranchId } : undefined);
    await setOutletMode(tx, ctx.orgId, "multi");
    await audit(tx, { organizationId: ctx.orgId, branchId: branch.id, actor: { type: "staff", id: ctx.userId }, action: "branch.created", entity: { type: "branch", id: branch.id }, after: { name: parsed.data.name, copiedFrom: parsed.data.copyFromBranchId ?? null }, requestId: ctx.requestId ?? null });
    return { branchId: branch.id };
  });
});
