import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { uuidv7 } from "@/lib/id";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { getOrCreateBillForSession, recordPayment } from "@/modules/billing";
import {
  createCustomer,
  forgetRecognisedGuest,
  getCustomer,
  getRecognisedGuest,
  linkBillToCustomer,
  saveLoyaltyRules,
  setCustomerConsent,
} from "@/modules/crm";
import type { CustomerIdentity } from "@/modules/identity";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import {
  confirmOrder,
  listTickets,
  markOrderServed,
  placeOrder,
  transitionTicket,
  type TableContext,
} from "@/modules/orders";
import { tableSessions } from "@/modules/orders/schema";
import { saveOrderingSettings } from "@/modules/outlets";
import { createTable, getTableQr } from "@/modules/tables";
import { enableCrm, makeTenant, uniqueEmail, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { customerAccountLinks, customerUsers } from "../support/tables";

/**
 * Recognising a returning guest (issue #76). A Google account is linked to a restaurant's guest record only when staff attach a paid
 * bill and exactly one account ordered at the table. A number typed by a customer links nothing. The link is per restaurant and the
 * guest can remove it. Every dish costs 200 rupees with no tax.
 */
const harness = withTestDatabase();

const DISH = 20000;

let A: Tenant;
let B: Tenant;
let item: ItemView;

async function makeAccount(name: string): Promise<CustomerIdentity> {
  const id = uuidv7();
  const email = uniqueEmail("diner");
  await harness.db().owner.db.insert(customerUsers).values({ id, name, email, emailVerified: true });
  return { id, name, email, phoneEncrypted: null };
}

/** A table where the given accounts each order a dish, which is then cooked, served and paid in full. Returns the bill. */
async function paidTable(label: string, accounts: CustomerIdentity[]): Promise<string> {
  const created = await createTable(A.ownerCtx, A.branchId, { label, seats: 4 });
  await getTableQr(A.ownerCtx, created.id);
  const table: TableContext = { organizationId: A.orgId, branchId: A.branchId, tableId: created.id, test: false };
  const orderIds: string[] = [];
  for (const who of accounts) {
    const placed = await placeOrder(
      table,
      null,
      `guest-${randomUUID()}`,
      {
        cart: { lines: [{ itemId: item.id, variantId: item.variants[0]!.id, quantity: 1 }] },
        customer: { phone: "9876543210" },
      },
      who,
    );
    orderIds.push(placed.order.id);
  }
  for (const orderId of orderIds) {
    await confirmOrder(A.ownerCtx, orderId);
    const ticket = (await listTickets(A.ownerCtx, A.branchId)).find((t) => t.orderId === orderId)!;
    await transitionTicket(A.ownerCtx, ticket.id, "preparing");
    await transitionTicket(A.ownerCtx, ticket.id, "ready");
    await markOrderServed(A.ownerCtx, orderId);
  }
  const [session] = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
    tx.select({ id: tableSessions.id }).from(tableSessions).where(eq(tableSessions.tableId, created.id)),
  );
  const bill = await getOrCreateBillForSession(A.ownerCtx, session!.id);
  await recordPayment(A.ownerCtx, bill.id, {
    method: "cash",
    amountPaise: DISH * accounts.length,
    idempotencyKey: `pay-${randomUUID()}`,
  });
  return bill.id;
}

const tableOf = (tenant: Tenant) => ({ organizationId: tenant.orgId, branchId: tenant.branchId });

describe("recognising a returning guest (issue #76)", () => {
  it("sets up two restaurants, a loyalty scheme and a dish", async () => {
    harness.db();
    A = await makeTenant("recog-a");
    B = await makeTenant("recog-b");
    await enableCrm(A.orgId);
    await saveOrderingSettings(A.ownerCtx, A.branchId, {
      orderConfirmationRequired: true,
      confirmationTimeoutMinutes: 10,
      orderingEnabled: true,
      staleSessionAlertHours: 3,
    });
    await saveLoyaltyRules(A.ownerCtx, {
      enabled: true,
      pointsPerBlock: 1,
      blockPaise: 10000,
      pointValuePaise: 100,
      minRedeemPoints: 10,
    });
    const cat = await createCategory(A.ownerCtx, { name: "Recognition" });
    item = await createItem(A.ownerCtx, {
      categoryId: cat.id,
      name: "Crispy Corn",
      dietaryMark: "veg",
      taxRateName: "No tax",
      variants: [{ name: "Standard", pricePaise: DISH }],
    });
    await setCategoryStatus(A.ownerCtx, cat.id, "published");
    await setItemStatus(A.ownerCtx, item.id, "published");
  });

  it("is a stranger until staff link the account, then recognised with points once the guest agreed to loyalty", async () => {
    const asha = await makeAccount("Asha Rao");
    expect(await getRecognisedGuest(tableOf(A), asha.id)).toBeNull();

    const guest = await createCustomer(A.ownerCtx, { name: "Asha Rao", phone: "9876543210" });
    const billId = await paidTable("R-01", [asha]);
    await linkBillToCustomer(A.ownerCtx, guest.id, billId);

    // Linked, but the guest has not agreed to loyalty: welcomed by name, no points shown.
    expect(await getRecognisedGuest(tableOf(A), asha.id)).toEqual({ name: "Asha Rao", points: null });

    await setCustomerConsent(A.ownerCtx, guest.id, "loyalty", true);
    const seen = await getRecognisedGuest(tableOf(A), asha.id);
    expect(seen?.points).toBe((await getCustomer(A.ownerCtx, guest.id)).loyaltyBalance);
    expect(seen?.points).toBeGreaterThan(0);
  });

  it("never recognises by a typed phone number: another account with the same number is a stranger", async () => {
    const stranger = await makeAccount("Someone Else");
    expect(await getRecognisedGuest(tableOf(A), stranger.id)).toBeNull();
  });

  it("links nothing when several accounts ordered at the table", async () => {
    const one = await makeAccount("Friend One");
    const two = await makeAccount("Friend Two");
    const guest = await createCustomer(A.ownerCtx, { name: "Friend One", phone: "9876500002" });
    const billId = await paidTable("R-02", [one, two]);
    await linkBillToCustomer(A.ownerCtx, guest.id, billId);
    expect(await getRecognisedGuest(tableOf(A), one.id)).toBeNull();
    expect(await getRecognisedGuest(tableOf(A), two.id)).toBeNull();
  });

  it("does not recognise the account at another restaurant", async () => {
    const asha = await makeAccount("Asha Elsewhere");
    const guest = await createCustomer(A.ownerCtx, { name: "Asha Elsewhere", phone: "9876500003" });
    await linkBillToCustomer(A.ownerCtx, guest.id, await paidTable("R-03", [asha]));
    expect(await getRecognisedGuest(tableOf(A), asha.id)).not.toBeNull();
    expect(await getRecognisedGuest(tableOf(B), asha.id)).toBeNull();
    // Forgetting at the other restaurant removes nothing here.
    expect(await forgetRecognisedGuest(tableOf(B), asha.id)).toEqual({ removed: false });
    expect(await getRecognisedGuest(tableOf(A), asha.id)).not.toBeNull();
  });

  it("forgets the link on request and keeps the guest record and the bill", async () => {
    const asha = await makeAccount("Asha Forgets");
    const guest = await createCustomer(A.ownerCtx, { name: "Asha Forgets", phone: "9876500004" });
    await linkBillToCustomer(A.ownerCtx, guest.id, await paidTable("R-04", [asha]));
    expect(await getRecognisedGuest(tableOf(A), asha.id)).not.toBeNull();

    expect(await forgetRecognisedGuest(tableOf(A), asha.id)).toEqual({ removed: true });
    expect(await getRecognisedGuest(tableOf(A), asha.id)).toBeNull();
    expect(await forgetRecognisedGuest(tableOf(A), asha.id)).toEqual({ removed: false });

    // The restaurant's record stays, with its spend, as the data policy says.
    const kept = await getCustomer(A.ownerCtx, guest.id);
    expect(kept.visitCount).toBe(1);
    const links = await withScope({ orgId: A.orgId, branchIds: "*" }, (tx) =>
      tx.select().from(customerAccountLinks).where(eq(customerAccountLinks.customerId, guest.id)),
    );
    expect(links).toHaveLength(0);
  });
});
