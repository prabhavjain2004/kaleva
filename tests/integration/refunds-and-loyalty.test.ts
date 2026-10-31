import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { clearOutboxConsumers } from "@/lib/outbox";
import { dispatchPendingOutboxEvents } from "@/lib/outbox/dispatcher";
import { bills, getBill, issueRefund, recordPayment, refunds } from "@/modules/billing";
import {
  createCustomer,
  getCustomer,
  linkBillToCustomer,
  pointsForBill,
  registerCrmConsumer,
  saveLoyaltyRules,
} from "@/modules/crm";
import { makeWorld, openBillAt, type World } from "../support/world";
import { withTestDatabase } from "../support/harness";

/**
 * Refunds and loyalty (issues #50 and #53). One dish costs 250 rupees plus 5% GST, so a bill for one dish is 262.50 rupees.
 */
const harness = withTestDatabase();
let w: World;

const ctx = () => w.T.ownerCtx;
const RULES = { enabled: true, pointsPerBlock: 2, blockPaise: 10000, pointValuePaise: 100, minRedeemPoints: 5 };

beforeAll(async () => {
  harness.db();
  clearOutboxConsumers();
  registerCrmConsumer();
  w = await makeWorld("refunds");
  await saveLoyaltyRules(ctx(), RULES);
}, 180_000);

/** A bill paid ₹100 in cash and the rest by UPI. */
async function billPaidInTwoTenders(label: string, quantity = 1) {
  const { bill } = await openBillAt(w, label, quantity);
  const cash = await recordPayment(ctx(), bill.id, {
    method: "cash",
    amountPaise: 10000,
    idempotencyKey: `cash-${randomUUID()}`,
  });
  const upi = await recordPayment(ctx(), bill.id, {
    method: "upi_manual",
    amountPaise: bill.duePaise - 10000,
    idempotencyKey: `upi-${randomUUID()}`,
  });
  return { billId: bill.id, totalPaise: bill.totalPaise, cashId: cash.paymentId, upiId: upi.paymentId };
}

const refundRows = (billId: string) =>
  harness.db().owner.db.select().from(refunds).where(eq(refunds.billId, billId));

describe("#50 a refund cannot give back more than a payment took", () => {
  it("stops two refunds that are each small enough but together exceed the cash payment", async () => {
    const { billId, cashId } = await billPaidInTwoTenders("cap");

    // Each is under the ₹100 cash payment and the total is under the bill, but the drawer cannot pay out ₹160 of ₹100.
    await issueRefund(ctx(), billId, { paymentId: cashId, amountPaise: 8000, reason: "Wrong dish" });
    await expect(
      issueRefund(ctx(), billId, { paymentId: cashId, amountPaise: 8000, reason: "Wrong dish again" }),
    ).rejects.toMatchObject({ code: "rule_violation" });

    // What is left on the payment can still be refunded, and then no more.
    await issueRefund(ctx(), billId, { paymentId: cashId, amountPaise: 2000, reason: "Rest of the cash" });
    await expect(
      issueRefund(ctx(), billId, { paymentId: cashId, amountPaise: 1, reason: "One more paisa" }),
    ).rejects.toMatchObject({ code: "rule_violation" });

    const rows = await refundRows(billId);
    expect(rows.filter((r) => r.paymentId === cashId).reduce((sum, r) => sum + r.amountPaise, 0)).toBe(10000);
  });

  it("allocates a refund that names no payment across the tenders, so every refund has one", async () => {
    const { billId, totalPaise, cashId, upiId } = await billPaidInTwoTenders("alloc");

    const everything = await issueRefund(ctx(), billId, { amountPaise: totalPaise, reason: "Guest left unhappy" });
    expect(everything.refundIds).toHaveLength(2);
    expect(everything.refundedTotalPaise).toBe(totalPaise);

    const rows = await refundRows(billId);
    expect(rows.every((r) => r.paymentId !== null)).toBe(true);
    expect(rows.find((r) => r.paymentId === cashId)?.amountPaise).toBe(10000);
    expect(rows.find((r) => r.paymentId === upiId)?.amountPaise).toBe(totalPaise - 10000);

    // Nothing is left to give back.
    await expect(
      issueRefund(ctx(), billId, { amountPaise: 1, reason: "Too much" }),
    ).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("takes an unnamed refund from the payments that still have money left on them", async () => {
    const { billId, cashId, upiId } = await billPaidInTwoTenders("alloc-left");
    // Use up the UPI payment, then refund without naming one: it can only come from the cash.
    const upiAmount = (await getBill(ctx(), billId)).payments.find((p) => p.id === upiId)!.amountPaise;
    await issueRefund(ctx(), billId, { paymentId: upiId, amountPaise: upiAmount, reason: "UPI part" });
    await issueRefund(ctx(), billId, { amountPaise: 3000, reason: "Dessert not served" });

    const unnamed = (await refundRows(billId)).filter((r) => r.reason === "Dessert not served");
    expect(unnamed).toHaveLength(1);
    expect(unnamed[0]?.paymentId).toBe(cashId);
  });

  it("keeps a refunded bill paid with nothing due, and shows what was given back", async () => {
    const { billId } = await billPaidInTwoTenders("status");
    await issueRefund(ctx(), billId, { amountPaise: 5000, reason: "Goodwill" });

    const [bill] = await harness.db().owner.db.select().from(bills).where(eq(bills.id, billId));
    expect(bill?.status).toBe("paid");
    expect(bill?.duePaise).toBe(0);
    expect(bill?.refundedPaise).toBe(5000);
    const view = await getBill(ctx(), billId);
    expect(view.duePaise).toBe(0);
    expect(view.refundedPaise).toBe(5000);
  });
});

describe("#53 a refund takes the guest's points and spend back", () => {
  const guest = async (label: string) =>
    (await createCustomer(ctx(), { name: label, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}`, consents: { loyalty: true } })).id;

  it("takes everything back when the bill is refunded in full", async () => {
    const guestId = await guest("Full Refund");
    const { billId, totalPaise } = await billPaidInTwoTenders("loyal-full");
    const earned = (await linkBillToCustomer(ctx(), guestId, billId)).pointsAwarded;
    expect(earned).toBe(pointsForBill(totalPaise, RULES));
    expect(earned).toBeGreaterThan(0);
    expect(await getCustomer(ctx(), guestId)).toMatchObject({ visitCount: 1, loyaltyBalance: earned, totalSpendPaise: totalPaise });

    await issueRefund(ctx(), billId, { amountPaise: totalPaise, reason: "Guest left unhappy" });
    await dispatchPendingOutboxEvents(200);

    const after = await getCustomer(ctx(), guestId);
    expect(after).toMatchObject({ visitCount: 0, loyaltyBalance: 0, totalSpendPaise: 0 });
    expect(after.ledger.some((l) => l.reason === "refund_reversed" && l.pointsChange === -earned)).toBe(true);

    // The same event again changes nothing.
    await dispatchPendingOutboxEvents(200);
    expect(await getCustomer(ctx(), guestId)).toMatchObject({ visitCount: 0, loyaltyBalance: 0, totalSpendPaise: 0 });
  });

  it("takes back in proportion for a part refund, then the rest for a later one", async () => {
    const guestId = await guest("Part Refund");
    const { billId, totalPaise } = await billPaidInTwoTenders("loyal-part", 2); // 525.00
    const earned = (await linkBillToCustomer(ctx(), guestId, billId)).pointsAwarded;
    expect(earned).toBe(10);

    await issueRefund(ctx(), billId, { amountPaise: Math.floor(totalPaise / 2), reason: "Half returned" });
    await dispatchPendingOutboxEvents(200);
    const half = await getCustomer(ctx(), guestId);
    expect(half.visitCount).toBe(1); // still a visit
    expect(half.totalSpendPaise).toBe(totalPaise - Math.floor(totalPaise / 2));
    expect(half.loyaltyBalance).toBe(5); // half of the 10 points

    await issueRefund(ctx(), billId, { amountPaise: totalPaise - Math.floor(totalPaise / 2), reason: "The rest" });
    await dispatchPendingOutboxEvents(200);
    expect(await getCustomer(ctx(), guestId)).toMatchObject({ visitCount: 0, loyaltyBalance: 0, totalSpendPaise: 0 });
  });

  it("earns only on what was kept when the refund came before the bill was attached", async () => {
    const guestId = await guest("Late Link");
    const { billId, totalPaise } = await billPaidInTwoTenders("loyal-late");
    await issueRefund(ctx(), billId, { amountPaise: 10000, reason: "Dessert refunded" });

    const awarded = (await linkBillToCustomer(ctx(), guestId, billId)).pointsAwarded;
    expect(awarded).toBe(pointsForBill(totalPaise - 10000, RULES));
    const g = await getCustomer(ctx(), guestId);
    expect(g.totalSpendPaise).toBe(totalPaise - 10000);

    // The refund's own event, delivered later, must not take the points a second time.
    await dispatchPendingOutboxEvents(200);
    expect(await getCustomer(ctx(), guestId)).toMatchObject({ loyaltyBalance: awarded, totalSpendPaise: totalPaise - 10000 });
  });

  it("never takes the balance below zero if the guest already used the points", async () => {
    const guestId = await guest("Spent Points");
    const { billId, totalPaise } = await billPaidInTwoTenders("loyal-spent");
    const earned = (await linkBillToCustomer(ctx(), guestId, billId)).pointsAwarded;
    expect(earned).toBeGreaterThan(0);
    // The guest has used all but two of the points on another bill (a staff correction stands in for it here).
    const { adjustLoyaltyPoints } = await import("@/modules/crm");
    await adjustLoyaltyPoints(ctx(), guestId, -(earned - 2), "Used on another bill");

    await issueRefund(ctx(), billId, { amountPaise: totalPaise, reason: "Full refund" });
    await dispatchPendingOutboxEvents(200);

    const after = await getCustomer(ctx(), guestId);
    expect(after.loyaltyBalance).toBe(0);
    expect(after.totalSpendPaise).toBe(0);
  });

  it("leaves a bill that no guest was attached to alone", async () => {
    const { billId, totalPaise } = await billPaidInTwoTenders("loyal-none");
    await issueRefund(ctx(), billId, { amountPaise: totalPaise, reason: "Full refund" });
    await expect(dispatchPendingOutboxEvents(200)).resolves.toBeGreaterThanOrEqual(0);
  });
});
