import { createCategory, createItem, setCategoryStatus, setItemStatus } from "@/modules/menu";
import { confirmOrder, getTableBoard, placeOrder, type TableContext } from "@/modules/orders";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import { addTaxRate } from "@/modules/taxes";
import { createTable, getTableQr } from "@/modules/tables";
import { enableCrm, makeTenant, type Tenant } from "./fixtures";

/**
 * A restaurant with a published menu (one dish at ₹250 plus 5% GST) and helpers to put a table through
 * an order, a bill and a payment, built through the real services. Shared by the Phase 9 tests.
 */
export type World = {
  T: Tenant;
  categoryId: string;
  itemId: string;
  variantId: string;
  newTable: (label: string) => Promise<TableContext & { token: string }>;
};

export async function makeWorld(label: string, plan: "starter" | "growth" | "enterprise" = "enterprise"): Promise<World> {
  const T = await makeTenant(label, { plan });
  await enableCrm(T.orgId);
  await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  const cat = await createCategory(T.ownerCtx, { name: `${label} starters` });
  await setCategoryStatus(T.ownerCtx, cat.id, "published");
  const item = await createItem(T.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 25000 }],
  });
  await setItemStatus(T.ownerCtx, item.id, "published");
  return {
    T,
    categoryId: cat.id,
    itemId: item.id,
    variantId: item.variants[0]!.id,
    newTable: async (tableLabel) => {
      const table = await createTable(T.ownerCtx, T.branchId, { label: tableLabel, seats: 4 });
      const qr = await getTableQr(T.ownerCtx, table.id);
      return {
        organizationId: T.orgId,
        branchId: T.branchId,
        tableId: table.id,
        test: false,
        token: qr.url.split("/t/")[1] as string,
      };
    },
  };
}

let seq = 0;
export async function orderAt(w: World, table: TableContext, quantity = 1) {
  seq += 1;
  return placeOrder(table, null, `world-${seq}-${Date.now()}`, {
    cart: { lines: [{ itemId: w.itemId, variantId: w.variantId, quantity }] },
    customer: { name: "Guest Person", phone: "9876543210" },
  });
}

/** Places and confirms an order and returns the table's open bill. */
export async function openBillAt(w: World, label: string, quantity = 1) {
  const table = await w.newTable(label);
  const placed = await orderAt(w, table, quantity);
  await confirmOrder(w.T.ownerCtx, placed.order.id);
  const board = await getTableBoard(w.T.ownerCtx, w.T.branchId);
  const sessionId = board.find((t) => t.tableId === table.tableId)!.sessionId!;
  const bill = await getOrCreateBillForSession(w.T.ownerCtx, sessionId);
  return { table, bill, sessionId, orderId: placed.order.id };
}

/** Pays a bill in full in cash. */
export async function payInFull(w: World, billId: string, dueP: number) {
  return recordPayment(w.T.ownerCtx, billId, {
    method: "cash",
    amountPaise: dueP,
    idempotencyKey: `world-pay-${billId}`,
  });
}
