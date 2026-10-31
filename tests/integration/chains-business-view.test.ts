import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import {
  assignPermissionSet,
  createSetFromTemplate,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { confirmOrder } from "@/modules/orders";
import { getBusinessView, getOverviewReport } from "@/modules/reports";
import { businessDate } from "@/lib/time";
import { createMembership } from "@/modules/tenancy";
import { listOutlets } from "@/modules/outlets";
import { makeUser } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { makeWorld, openBillAt, orderAt, payInFull, type World } from "../support/world";

/**
 * The Business view across outlets (issue #36): one screen of today for every outlet a person can see reports for. It reads
 * through the same report services as the Reports screen, so the business total is the sum of its rows.
 */
const harness = withTestDatabase();
let W: World;
let ownerView: TenantContext;
let areaManagerFirstOutlet: TenantContext;
let cashier: TenantContext;
let paidBillId: string;

async function staffWith(label: string, templateKey: string, branchIds: string[] | "*"): Promise<TenantContext> {
  const person = await makeUser(label);
  await withScope({ orgId: W.T.orgId, userId: W.T.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: person.id, organizationId: W.T.orgId, kind: "staff" }),
  );
  const set = await createSetFromTemplate(W.T.ownerCtx, templateKey);
  await assignPermissionSet(W.T.ownerCtx, person.id, {
    permissionSetId: set.id,
    allBranches: branchIds === "*",
    branchIds: branchIds === "*" ? [] : branchIds,
  });
  return (await loadTenantContext({ userId: person.id, orgId: W.T.orgId })) as TenantContext;
}

beforeAll(async () => {
  harness.db();
  W = await makeWorld("chains");
  ownerView = await staffWith("chains-owner-view", "owner_view", "*");
  areaManagerFirstOutlet = await staffWith("chains-area", "area_manager", [W.T.branchId]);
  cashier = await W.T.cashierCtx();
  const paid = await openBillAt(W, "T1");
  paidBillId = paid.bill.id;
  await payInFull(W, paid.bill.id, paid.bill.totalPaise);
}, 240_000);

describe("getBusinessView", () => {
  it("shows every outlet to an Admin, and its total is the sum of the outlet rows", async () => {
    const view = await getBusinessView(W.T.ownerCtx);
    expect(view.outlets.map((o) => o.branchId).sort()).toEqual([W.T.branchId, W.T.secondBranchId].sort());
    expect(view.totals.billsCount).toBe(view.outlets.reduce((n, o) => n + o.billsCount, 0));
    expect(view.totals.netSalesPaise).toBe(view.outlets.reduce((n, o) => n + o.netSalesPaise, 0));
    expect(view.totals.totalBilledPaise).toBe(view.outlets.reduce((n, o) => n + o.totalBilledPaise, 0));
  });

  it("each row equals the Reports screen's numbers for that outlet and day", async () => {
    const view = await getBusinessView(W.T.ownerCtx);
    for (const row of view.outlets) {
      const report = await getOverviewReport(W.T.ownerCtx, {
        branchId: row.branchId,
        from: row.businessDate,
        to: row.businessDate,
      });
      expect(row.billsCount).toBe(report.totalBillsCount);
      expect(row.netSalesPaise).toBe(report.netSalesPaise);
      expect(row.aovPaise).toBe(report.aovPaise);
    }
    // The bill paid in beforeAll is today's sale at the first outlet (when the outlet's day and the calendar day agree).
    const first = view.outlets.find((o) => o.branchId === W.T.branchId)!;
    if (first.businessDate === new Date().toISOString().slice(0, 10)) {
      expect(first.billsCount).toBeGreaterThanOrEqual(1);
      expect(paidBillId).toBeTruthy();
    }
    expect(view.outlets.find((o) => o.branchId === W.T.secondBranchId)?.billsCount).toBe(0);
  });

  it("an owner who can only read reports sees every outlet without switching, and cannot confirm an order", async () => {
    const view = await getBusinessView(ownerView);
    expect(view.outlets).toHaveLength(2);
    const table = await W.newTable("T-owner");
    const placed = await orderAt(W, table);
    await expect(confirmOrder(ownerView, placed.order.id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("a person sees only the outlets they hold reports for; nobody without reports sees any", async () => {
    const view = await getBusinessView(areaManagerFirstOutlet);
    expect(view.outlets.map((o) => o.branchId)).toEqual([W.T.branchId]);
    const none = await getBusinessView(cashier);
    expect(none.outlets).toEqual([]);
    expect(none.totals.billsCount).toBe(0);
  });

  it("flags tables open for a long time and orders waiting too long, outlet by outlet", async () => {
    const now = new Date();
    const calm = await getBusinessView(W.T.ownerCtx, now);
    const calmFirst = calm.outlets.find((o) => o.branchId === W.T.branchId)!;
    expect(calmFirst.longOpenTables).toBe(0);

    // Hours later the same open table and the unconfirmed order are overdue.
    const later = new Date(now.getTime() + 6 * 3_600_000);
    const view = await getBusinessView(W.T.ownerCtx, later);
    const first = view.outlets.find((o) => o.branchId === W.T.branchId)!;
    expect(first.longOpenTables).toBeGreaterThanOrEqual(1);
    expect(first.lateOrders).toBeGreaterThanOrEqual(1);
    const kinds = first.exceptions.map((e) => e.kind);
    expect(kinds).toContain("long_open_tables");
    expect(kinds).toContain("late_orders");
    expect(view.exceptions.filter((e) => e.branchId === W.T.branchId).length).toBe(first.exceptions.length);
    expect(view.outlets.find((o) => o.branchId === W.T.secondBranchId)?.exceptions).toEqual([]);
    expect(view.totals.lateOrders).toBe(view.outlets.reduce((n, o) => n + o.lateOrders, 0));
  });

  it("says yesterday has not been closed when it had sales and no close", async () => {
    const outlets = await listOutlets(W.T.ownerCtx);
    const first = outlets.find((o) => o.id === W.T.branchId)!;
    // A day later, the day of the first sale is "yesterday".
    const nextDay = new Date(Date.now() + 24 * 3_600_000);
    const view = await getBusinessView(W.T.ownerCtx, nextDay);
    const row = view.outlets.find((o) => o.branchId === W.T.branchId)!;
    const yesterday = businessDate(new Date(), first.timezone, first.businessDayCutoff);
    const report = await getOverviewReport(W.T.ownerCtx, { branchId: W.T.branchId, from: yesterday, to: yesterday });
    expect(row.exceptions.some((e) => e.kind === "day_not_closed")).toBe(report.totalBillsCount > 0);
  });

  it("keeps another restaurant's outlets out", async () => {
    const other = await makeWorld("chains-other");
    const view = await getBusinessView(other.T.ownerCtx);
    expect(view.outlets.map((o) => o.branchId)).not.toContain(W.T.branchId);
  });
});
