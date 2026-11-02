import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import {
  assignPermissionSet,
  assignWaiterToTable,
  deactivateMember,
  listAssignmentsForBranch,
  listWaiterCandidates,
  loadTenantContext,
  unassignWaiterFromTable,
  type TenantContext,
} from "@/modules/access";
import { createMembership } from "@/modules/tenancy";
import {
  callWaiter,
  listServiceRequests,
  participantTokenFor,
  placeOrder,
  type TableContext,
} from "@/modules/orders";
import { serviceRequests } from "@/modules/orders/schema";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import { createTable, getTableQr } from "@/modules/tables";
import { auditLogs } from "../support/tables";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Waiters on tables (issue #75). Two waiters work the same outlet. A call from a table is shown first to the waiter who looks after
 * it, dimmed for the other, and for everyone once it has waited two minutes. A table with no waiter behaves as before.
 */
const harness = withTestDatabase();

let A: Tenant;
let B: Tenant;
let ravi: { id: string; ctx: TenantContext };
let meera: { id: string; ctx: TenantContext };
let item: ItemView;

async function makeWaiter(label: string) {
  const user = await makeUser(`${label}-${A.label}`);
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: user.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, user.id, {
    permissionSetId: A.sets["waiter"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  const ctx = (await loadTenantContext({ userId: user.id, orgId: A.orgId })) as TenantContext;
  return { id: user.id, ctx };
}

async function tableWithGuest(label: string): Promise<{ table: TableContext; guestToken: string }> {
  const created = await createTable(A.ownerCtx, A.branchId, { label, seats: 4 });
  await getTableQr(A.ownerCtx, created.id);
  const table: TableContext = { organizationId: A.orgId, branchId: A.branchId, tableId: created.id, test: false };
  const guestKey = `guest-${randomUUID()}`;
  await placeOrder(table, null, guestKey, {
    cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
    customer: { name: "Table Guest", phone: "9876543210" },
  });
  return { table, guestToken: participantTokenFor(guestKey, table.tableId) };
}

const emphasisFor = async (ctx: TenantContext, label: string) =>
  (await listServiceRequests(ctx, A.branchId)).find((r) => r.tableLabel === label)?.emphasis;

/** Pretends the call was made some minutes ago, so the two-minute rule can be checked without waiting. */
async function ageRequests(minutes: number): Promise<void> {
  await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, async (tx) => {
    const rows = await tx.select().from(serviceRequests).where(eq(serviceRequests.branchId, A.branchId));
    for (const row of rows) {
      await tx
        .update(serviceRequests)
        .set({ createdAt: new Date(row.createdAt.getTime() - minutes * 60_000) })
        .where(eq(serviceRequests.id, row.id));
    }
  });
}

describe("waiters on tables (issue #75)", () => {
  it("sets up two restaurants, two waiters and a dish", async () => {
    harness.db();
    A = await makeTenant("waiters-a");
    B = await makeTenant("waiters-b");
    ravi = await makeWaiter("ravi");
    meera = await makeWaiter("meera");
    const cat = await createCategory(A.ownerCtx, { name: "Waiters" });
    item = await createItem(A.ownerCtx, {
      categoryId: cat.id,
      name: "Crispy Corn",
      dietaryMark: "veg",
      taxRateName: "No tax",
      variants: [{ name: "Standard", pricePaise: 20000 }],
    });
    await setCategoryStatus(A.ownerCtx, cat.id, "published");
    await setItemStatus(A.ownerCtx, item.id, "published");
  });

  it("lets a manager assign a waiter, lists it, and audits the assignment and its removal", async () => {
    const { table } = await tableWithGuest("W-01");
    const candidates = await listWaiterCandidates(A.ownerCtx, A.branchId);
    expect(candidates.map((c) => c.userId)).toEqual(expect.arrayContaining([ravi.id, meera.id]));

    await assignWaiterToTable(A.ownerCtx, table.tableId, ravi.id);
    const listed = await listAssignmentsForBranch(A.ownerCtx, A.branchId);
    expect(listed.find((a) => a.tableId === table.tableId)?.userId).toBe(ravi.id);

    await unassignWaiterFromTable(A.ownerCtx, table.tableId);
    expect((await listAssignmentsForBranch(A.ownerCtx, A.branchId)).some((a) => a.tableId === table.tableId)).toBe(false);

    const actions = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
      tx
        .select({ action: auditLogs.action })
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, table.tableId), eq(auditLogs.entityType, "table"))),
    );
    expect(actions.map((a) => a.action)).toEqual(
      expect.arrayContaining(["table.waiter_assigned", "table.waiter_unassigned"]),
    );
  });

  it("refuses a waiter who tries to assign, and someone who cannot answer calls as the waiter", async () => {
    const { table } = await tableWithGuest("W-02");
    await expect(assignWaiterToTable(ravi.ctx, table.tableId, ravi.id)).rejects.toThrow();
    await expect(unassignWaiterFromTable(ravi.ctx, table.tableId)).rejects.toThrow();
    // The cashier works at the outlet but holds no right to answer calls.
    await expect(assignWaiterToTable(A.ownerCtx, table.tableId, A.cashier.id)).rejects.toThrow();
  });

  it("shows a call first to the assigned waiter, dimmed to the other, and to everyone after two minutes", async () => {
    const { table, guestToken } = await tableWithGuest("W-03");
    await assignWaiterToTable(A.ownerCtx, table.tableId, ravi.id);
    await callWaiter(table, guestToken);

    expect(await emphasisFor(ravi.ctx, "W-03")).toBe("yours");
    expect(await emphasisFor(meera.ctx, "W-03")).toBe("dimmed");

    await ageRequests(2);
    expect(await emphasisFor(ravi.ctx, "W-03")).toBe("yours");
    expect(await emphasisFor(meera.ctx, "W-03")).toBe("everyone");
  });

  it("leaves a table with no waiter exactly as it was", async () => {
    const { table, guestToken } = await tableWithGuest("W-04");
    await callWaiter(table, guestToken);
    expect(await emphasisFor(ravi.ctx, "W-04")).toBe("normal");
    expect(await emphasisFor(meera.ctx, "W-04")).toBe("normal");
  });

  it("takes a waiter off their tables when they are deactivated", async () => {
    const { table } = await tableWithGuest("W-05");
    await assignWaiterToTable(A.ownerCtx, table.tableId, meera.id);
    await deactivateMember(A.ownerCtx, meera.id);
    const listed = await listAssignmentsForBranch(A.ownerCtx, A.branchId);
    expect(listed.some((a) => a.userId === meera.id)).toBe(false);
  });

  it("shows another restaurant nothing and lets it change nothing", async () => {
    const { table } = await tableWithGuest("W-06");
    await assignWaiterToTable(A.ownerCtx, table.tableId, ravi.id);
    await expect(listAssignmentsForBranch(B.ownerCtx, A.branchId)).rejects.toThrow();
    await expect(assignWaiterToTable(B.ownerCtx, table.tableId, ravi.id)).rejects.toThrow();
    await expect(unassignWaiterFromTable(B.ownerCtx, table.tableId)).rejects.toThrow();
  });
});
