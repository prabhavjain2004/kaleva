import { beforeAll, describe, expect, it } from "vitest";
import {
  assignPermissionSet,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import {
  getOpenNowState,
  getOutletSettings,
  removeSpecialHours,
  saveHours,
  saveOrderingSettings,
  saveSpecialHours,
  setOpenNow,
} from "@/modules/outlets";
import { loadTableMenu } from "@/modules/publicsite";
import { createTable, getTableQr, resolveQrToken } from "@/modules/tables";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { addDays, localDate, zonedTimeToUtc } from "@/lib/time";
import { forTenant, makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
const TZ = "Asia/Kolkata";
let A: Tenant;
let B: Tenant;
let manager: TenantContext;
let cashier: TenantContext;
let scanned: NonNullable<Awaited<ReturnType<typeof resolveQrToken>>>;

const today = () => localDate(new Date(), TZ);
const at = (date: string, time: string) => zonedTimeToUtc(date, time, TZ);
const everyDay = (opensAt: string, closesAt: string) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt, closesAt }));
const orderingState = async (when: Date) => (await loadTableMenu(scanned, when))?.ordering;

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("sph-a");
  B = await makeTenant("sph-b");
  cashier = await A.cashierCtx();
  // A Branch Manager on the first outlet only.
  const m = await makeUser("sph-a-manager");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: m.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, m.id, {
    permissionSetId: A.sets["branch_manager"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  manager = (await loadTenantContext({ userId: m.id, orgId: A.orgId })) as TenantContext;
  const table = await createTable(A.ownerCtx, A.branchId, { label: "Table 1", seats: 4 });
  const qr = await getTableQr(A.ownerCtx, table.id);
  scanned = (await resolveQrToken(qr.url.split("/t/")[1] as string))!;
}, 240_000);

describe("special hours (a festive night or a holiday)", () => {
  it("replace the weekly hours on their date, including a late finish into the next morning", async () => {
    const day = addDays(today(), 3);
    await saveHours(A.ownerCtx, A.branchId, everyDay("11:00", "23:00"));
    await saveSpecialHours(A.ownerCtx, A.branchId, {
      date: day,
      closed: false,
      opensAt: "18:00",
      closesAt: "02:00",
      note: "Diwali night",
    });
    // The weekly hours would be open at noon; the special hours say 6 pm.
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: false, reason: "closed" });
    // Past the usual 11 pm close, and into the small hours of the next morning.
    expect(await orderingState(at(day, "23:30"))).toEqual({ open: true, reason: null });
    expect(await orderingState(at(addDays(day, 1), "01:00"))).toEqual({ open: true, reason: null });
    expect(await orderingState(at(addDays(day, 1), "03:00"))).toEqual({ open: false, reason: "closed" });
    // Other dates keep the weekly hours.
    expect(await orderingState(at(addDays(day, 1), "12:00"))).toEqual({ open: true, reason: null });
    const view = await getOutletSettings(A.ownerCtx, A.branchId);
    expect(view.special).toEqual([{ date: day, closed: false, opensAt: "18:00", closesAt: "02:00", note: "Diwali night" }]);
    await removeSpecialHours(A.ownerCtx, A.branchId, day);
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: true, reason: null });
    expect((await getOutletSettings(A.ownerCtx, A.branchId)).special).toEqual([]);
    await saveHours(A.ownerCtx, A.branchId, []);
  });

  it("can close a whole date, even for an outlet with no weekly hours", async () => {
    const day = addDays(today(), 4);
    await saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: true });
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: false, reason: "closed" });
    expect(await orderingState(at(addDays(day, 1), "12:00"))).toEqual({ open: true, reason: null });
    await removeSpecialHours(A.ownerCtx, A.branchId, day);
  });

  it("saves a date again by replacing it, and refuses bad input and dates that have passed", async () => {
    const day = addDays(today(), 5);
    await saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: false, opensAt: "10:00", closesAt: "12:00" });
    await saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: false, opensAt: "20:00", closesAt: "23:00" });
    const mine = (await getOutletSettings(A.ownerCtx, A.branchId)).special.filter((s) => s.date === day);
    expect(mine).toEqual([{ date: day, closed: false, opensAt: "20:00", closesAt: "23:00", note: null }]);
    await expectApp(
      saveSpecialHours(A.ownerCtx, A.branchId, { date: addDays(today(), -1), closed: true }),
      "validation_failed",
      /today or a later date/,
    );
    await expectApp(saveSpecialHours(A.ownerCtx, A.branchId, { date: "2099-02-30", closed: true }), "validation_failed");
    await expectApp(
      saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: false, opensAt: "10:00", closesAt: "10:00" }),
      "validation_failed",
    );
    await expectApp(saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: false, opensAt: "10:00" }), "validation_failed");
    await removeSpecialHours(A.ownerCtx, A.branchId, day);
  });
});

describe("the Open now switch", () => {
  it("beats special hours and weekly hours, until it is switched off", async () => {
    const day = addDays(today(), 2);
    await saveHours(A.ownerCtx, A.branchId, everyDay("03:00", "03:01"));
    await saveSpecialHours(A.ownerCtx, A.branchId, { date: day, closed: true });
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: false, reason: "closed" });

    expect(await setOpenNow(A.ownerCtx, A.branchId, true)).toEqual({ changed: true });
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: true, reason: null });
    const on = await getOpenNowState(A.ownerCtx, A.branchId);
    expect(on).toMatchObject({ on: true, open: true });
    expect(on.since).toBeInstanceOf(Date);
    // Switching it on again changes nothing and is not audited a second time.
    expect(await setOpenNow(A.ownerCtx, A.branchId, true)).toEqual({ changed: false });

    expect(await setOpenNow(A.ownerCtx, A.branchId, false)).toEqual({ changed: true });
    expect(await orderingState(at(day, "12:00"))).toEqual({ open: false, reason: "closed" });
    expect(await getOpenNowState(A.ownerCtx, A.branchId)).toMatchObject({ on: false, since: null });

    const log = await forTenant(A.ownerCtx, (tx) =>
      listAuditLogs(tx, { limit: 20, action: "branch_hours.open_now_changed" }),
    );
    // One entry for switching on and one for switching off; the repeated "on" wrote nothing.
    expect(log.items.map((i) => (i.after as { openNow?: boolean }).openNow)).toEqual([false, true]);
    await removeSpecialHours(A.ownerCtx, A.branchId, day);
    await saveHours(A.ownerCtx, A.branchId, []);
  });

  it("does not override the Accept new orders switch", async () => {
    const settings = {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 5,
      staleSessionAlertHours: 4,
    };
    await saveOrderingSettings(A.ownerCtx, A.branchId, { ...settings, orderingEnabled: false });
    await setOpenNow(A.ownerCtx, A.branchId, true);
    expect(await orderingState(new Date())).toEqual({ open: false, reason: "off" });
    await setOpenNow(A.ownerCtx, A.branchId, false);
    await saveOrderingSettings(A.ownerCtx, A.branchId, { ...settings, orderingEnabled: true });
  });

  it("is per outlet", async () => {
    await setOpenNow(A.ownerCtx, A.branchId, true);
    expect((await getOpenNowState(A.ownerCtx, A.secondBranchId)).on).toBe(false);
    await setOpenNow(A.ownerCtx, A.branchId, false);
  });
});

describe("who may change hours", () => {
  it("lets a Branch Manager do both, at their own outlet", async () => {
    const day = addDays(today(), 6);
    await saveSpecialHours(manager, A.branchId, { date: day, closed: true });
    await setOpenNow(manager, A.branchId, true);
    expect((await getOpenNowState(manager, A.branchId)).on).toBe(true);
    await setOpenNow(manager, A.branchId, false);
    await removeSpecialHours(manager, A.branchId, day);
  });

  it("keeps a manager to the outlet they work in", async () => {
    await expectApp(setOpenNow(manager, A.secondBranchId, true), "forbidden");
    await expectApp(saveSpecialHours(manager, A.secondBranchId, { date: addDays(today(), 6), closed: true }), "forbidden");
  });

  it("refuses staff without the permission, with a plain message", async () => {
    await expectApp(setOpenNow(cashier, A.branchId, true), "forbidden", /change opening hours/);
    await expectApp(saveSpecialHours(cashier, A.branchId, { date: addDays(today(), 6), closed: true }), "forbidden");
    await expectApp(removeSpecialHours(cashier, A.branchId, addDays(today(), 6)), "forbidden");
    await expectApp(getOpenNowState(cashier, A.branchId), "forbidden");
  });

  it("never reaches another restaurant's outlet", async () => {
    await expectApp(setOpenNow(B.ownerCtx, A.branchId, true), "not_found");
    await expectApp(saveSpecialHours(B.ownerCtx, A.branchId, { date: addDays(today(), 6), closed: true }), "not_found");
    await expectApp(removeSpecialHours(B.ownerCtx, A.branchId, addDays(today(), 6)), "not_found");
    await expectApp(getOpenNowState(B.ownerCtx, A.branchId), "not_found");
    // Nothing leaked into A either.
    expect((await getOpenNowState(A.ownerCtx, A.branchId)).on).toBe(false);
  });
});
