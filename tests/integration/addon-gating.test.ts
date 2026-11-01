import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { createCoupon, createCustomer, getRetentionSummary, listCoupons, listCustomers } from "@/modules/crm";
import { plans } from "@/modules/subscriptions/schema";
import { branchEntitlements, listEnabledAddons, requireEntitlement } from "@/modules/subscriptions";
import { enableCrm, makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * A module that has not been paid for is not there: the menu leaves it out and the services behind it refuse (braindump A162).
 * Inventory comes in the trial and is bought for 99 rupees a month. CRM is not for sale yet and is switched on by a Super Admin.
 */
const harness = withTestDatabase();

const DAY = 24 * 60 * 60 * 1000;
let T: Tenant;

beforeAll(async () => {
  harness.db();
  T = await makeTenant("addon-gating");
}, 120_000);

describe("add-on gating", () => {
  it("shows Inventory in the trial and nothing else, and refuses the guest book without CRM", async () => {
    expect(await listEnabledAddons(T.ownerCtx)).toEqual(["inventory"]);
    await expect(requireEntitlement(T.ownerCtx, "inventory", T.branchId)).resolves.toBeUndefined();

    await expect(listCustomers(T.ownerCtx)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(createCustomer(T.ownerCtx, { name: "Asha Rao", phone: "9876512345" })).rejects.toMatchObject({ code: "rule_violation" });
    await expect(getRetentionSummary(T.ownerCtx)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(listCoupons(T.ownerCtx)).rejects.toMatchObject({ code: "rule_violation" });
    await expect(createCoupon(T.ownerCtx, { code: "NOCRM", type: "percent", value: 1000 })).rejects.toMatchObject({ code: "rule_violation" });
  });

  it("is the same for the staff of that restaurant", async () => {
    const cashier = await T.cashierCtx();
    expect(await listEnabledAddons(cashier)).toEqual(["inventory"]);
    await expect(listCustomers(cashier)).rejects.toMatchObject({ code: expect.stringMatching(/rule_violation|forbidden/) });
  });

  it("opens the guest book when a Super Admin switches CRM on", async () => {
    await enableCrm(T.orgId);
    expect((await listEnabledAddons(T.ownerCtx)).sort()).toEqual(["crm", "inventory"]);
    await expect(listCustomers(T.ownerCtx)).resolves.toEqual([]);
  });

  it("takes Inventory away when its trial ends and nothing was bought", async () => {
    await withScope({ orgId: T.orgId, branchIds: "*", system: true }, async (tx) => {
      const [inv] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.slug, "inventory"));
      await tx
        .update(branchEntitlements)
        .set({ trialEndsAt: new Date(Date.now() - 2 * DAY), paidThrough: null })
        .where(eq(branchEntitlements.productId, inv!.id));
    });
    expect(await listEnabledAddons(T.ownerCtx)).toEqual(["crm"]);
    await expect(requireEntitlement(T.ownerCtx, "inventory", T.branchId)).rejects.toMatchObject({ code: "rule_violation" });
  });
});
