import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  getTableBoard,
  participantTokenFor,
  placeOrder,
  type TableContext,
} from "@/modules/orders";
import { saveTaxMode } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveServiceCharge, saveTaxDetails } from "@/modules/taxes";
import { getOrCreateBillForSession } from "@/modules/billing";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Money fixes in billing (issues #31, #32, #33, #34). Each describe builds its own restaurant, so a settings change in one cannot
 * leak into another. Every dish costs 200 rupees with 5% GST and the outlet charges 5% service, prices before tax.
 */
const harness = withTestDatabase();

type Restaurant = {
  T: Tenant;
  item: ItemView;
  table: (label: string) => Promise<TableContext>;
};

async function restaurant(label: string): Promise<Restaurant> {
  harness.db();
  const T = await makeTenant(label);
  await addTaxRate(T.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await saveTaxDetails(T.ownerCtx, {
    gstRegistered: true,
    legalName: "Kaleva Hospitality Pvt Ltd",
    gstin: "27AAPFU0939F1ZV",
  });
  await saveServiceCharge(T.ownerCtx, T.branchId, {
    enabled: true,
    ratePercent: 5,
    taxable: false,
  });
  const cat = await createCategory(T.ownerCtx, { name: "Money fixes" });
  const item = await createItem(T.ownerCtx, {
    categoryId: cat.id,
    name: "Crispy Corn",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 20000 }],
  });
  await setCategoryStatus(T.ownerCtx, cat.id, "published");
  await setItemStatus(T.ownerCtx, item.id, "published");
  return {
    T,
    item,
    table: async (tableLabel) => {
      const table = await createTable(T.ownerCtx, T.branchId, { label: tableLabel, seats: 4 });
      await getTableQr(T.ownerCtx, table.id);
      return { organizationId: T.orgId, branchId: T.branchId, tableId: table.id, test: false };
    },
  };
}

/** A guest orders `quantity` dishes. Pass the key of an earlier order to order again as the same guest. */
async function order(
  R: Restaurant,
  table: TableContext,
  options: { quantity?: number; sameGuestAs?: string } = {},
) {
  const key = `guest-${randomUUID()}`;
  const placed = await placeOrder(
    table,
    options.sameGuestAs ? participantTokenFor(options.sameGuestAs, table.tableId) : null,
    key,
    {
      cart: {
        lines: [
          { itemId: R.item.id, variantId: R.item.variants[0]!.id, quantity: options.quantity ?? 1 },
        ],
      },
      customer: { name: "Money Guest", phone: "9876543210" },
    },
  );
  if (placed.order.status === "pending_confirmation") {
    await confirmOrder(R.T.ownerCtx, placed.order.id);
  }
  return { key, order: placed.order };
}

async function sessionOf(R: Restaurant, table: TableContext): Promise<string> {
  const board = await getTableBoard(R.T.ownerCtx, R.T.branchId);
  const sessionId = board.find((t) => t.tableId === table.tableId)?.sessionId;
  if (!sessionId) throw new Error("The table has no open session");
  return sessionId;
}

describe("#33 a bill uses the terms its orders were placed under", () => {
  it("ignores a tax-mode or service-charge change made while the table is open, and gives the next table the new terms", async () => {
    const R = await restaurant("terms");
    const tableOne = await R.table("T-01");

    // 200 + 5% service + 5% tax on the dish = 220 rupees, prices before tax.
    const first = await order(R, tableOne);
    expect(first.order.totalPaise).toBe(22000);

    // The owner switches to prices-include-tax and a 12% service charge while the table is still eating.
    await saveTaxMode(R.T.ownerCtx, R.T.branchId, true);
    await saveServiceCharge(R.T.ownerCtx, R.T.branchId, {
      enabled: true,
      ratePercent: 12,
      taxable: false,
    });

    // The bill still agrees with the 220 rupees the guest was shown.
    const sessionId = await sessionOf(R, tableOne);
    const bill = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bill.pricingMode).toBe("tax_exclusive");
    expect(bill.serviceChargePaise).toBe(1000);
    expect(bill.totalPaise).toBe(22000);

    // A second order at the same table is priced under the same terms, so the bill is the sum of what was shown.
    const second = await order(R, tableOne, { sameGuestAs: first.key });
    expect(second.order.totalPaise).toBe(22000);
    const bothOrders = await getOrCreateBillForSession(R.T.ownerCtx, sessionId);
    expect(bothOrders.pricingMode).toBe("tax_exclusive");
    expect(bothOrders.totalPaise).toBe(44000);

    // The next table starts under the new terms: tax inside the 200, plus 12% service = 224 rupees.
    const tableTwo = await R.table("T-02");
    const fresh = await order(R, tableTwo);
    expect(fresh.order.totalPaise).toBe(22400);
    const freshBill = await getOrCreateBillForSession(R.T.ownerCtx, await sessionOf(R, tableTwo));
    expect(freshBill.pricingMode).toBe("tax_inclusive");
    expect(freshBill.totalPaise).toBe(22400);
  });
});
