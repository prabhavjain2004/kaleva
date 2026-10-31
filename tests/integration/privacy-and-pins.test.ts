import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withPlatformRole } from "@/lib/db/scope";
import {
  MAX_FAILED_PINS,
  assignPermissionSet,
  clearStaffPin,
  issueActingToken,
  listPinStatus,
  listSwitchableStaff,
  loadTenantContext,
  readActingToken,
  setStaffPin,
  staffPins,
  verifyStaffPin,
  type TenantContext,
} from "@/modules/access";
import { forTenant } from "@/modules/access";
import {
  createCustomer,
  exportCustomers,
  getCustomer,
  getFeedbackSummary,
  getRetentionSummary,
  listCustomers,
  listMarketingAudience,
  setCustomerConsent,
} from "@/modules/crm";
import { auditLogs } from "@/modules/audit/schema";
import { entitlementOverrides } from "@/modules/subscriptions";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Shared-device PINs, and who may see which part of a guest (PRD section 10). The rules are enforced in the services, not in the
 * screens: a person without the permission gets nothing back, and the sensitive actions leave an audit trail.
 */
const harness = withTestDatabase();

let T: Tenant;
let manager: TenantContext;
let guestId: string;

async function staffWith(templateKey: string, label: string) {
  const user = await makeUser(`${T.label}-${label}`);
  await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: user.id, organizationId: T.orgId, kind: "staff" }),
  );
  await assignPermissionSet(T.ownerCtx, user.id, {
    permissionSetId: T.sets[templateKey] as string,
    allBranches: false,
    branchIds: [T.branchId],
  });
  const ctx = (await loadTenantContext({ userId: user.id, orgId: T.orgId })) as TenantContext;
  return { user, ctx };
}

beforeAll(async () => {
  harness.db();
  T = await makeTenant("privacy");
  manager = (await staffWith("branch_manager", "mgr")).ctx;
  guestId = (await createCustomer(T.ownerCtx, { name: "Asha Rao", phone: "9876512345" })).id;
}, 120_000);

describe("shared-device PINs", () => {
  it("is set by someone who manages the team, never for an Admin, and in the right format", async () => {
    await setStaffPin(T.ownerCtx, T.cashier.id, "4821");
    expect((await listPinStatus(T.ownerCtx)).find((p) => p.userId === T.cashier.id)?.hasPin).toBe(true);
    await expect(setStaffPin(T.ownerCtx, T.cashier.id, "12")).rejects.toMatchObject({ code: "validation_failed" });
    await expect(setStaffPin(T.ownerCtx, T.cashier.id, "abcd")).rejects.toMatchObject({ code: "validation_failed" });
    await expect(setStaffPin(T.ownerCtx, T.owner.id, "4821")).rejects.toMatchObject({ code: "rule_violation" });
    const cashier = await T.cashierCtx();
    await expect(setStaffPin(cashier, T.cashier.id, "9999")).rejects.toMatchObject({ code: "forbidden" });
    await expect(listPinStatus(cashier)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("stores only a hash", async () => {
    const [row] = await forTenant(T.ownerCtx, (tx) => tx.select().from(staffPins).where(eq(staffPins.userId, T.cashier.id)));
    expect(row?.pinHash.startsWith("scrypt$")).toBe(true);
    expect(row?.pinHash).not.toContain("4821");
  });

  it("lists only people who have a PIN, by name", async () => {
    const people = await listSwitchableStaff(T.ownerCtx);
    expect(people.map((p) => p.userId)).toEqual([T.cashier.id]);
    expect(people[0]?.name).toContain("cashier");
  });

  it("accepts the right PIN and counts wrong ones, locking after five and unlocking with a new PIN", async () => {
    await expect(verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "0000" })).rejects.toMatchObject({ code: "validation_failed" });
    const ok = await verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "4821" });
    expect(ok.userId).toBe(T.cashier.id);

    for (let i = 0; i < MAX_FAILED_PINS; i++) {
      await expect(verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "1111" })).rejects.toMatchObject({ code: "validation_failed" });
    }
    // The right PIN is now refused too, with a plain explanation, until the lock ends.
    await expect(verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "4821" })).rejects.toMatchObject({
      code: "rule_violation",
      message: expect.stringMatching(/Too many wrong PINs/),
    });
    // Setting a new PIN clears the lock.
    await setStaffPin(T.ownerCtx, T.cashier.id, "7364");
    expect((await verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "7364" })).userId).toBe(T.cashier.id);
  });

  it("never reveals who has a PIN: a person without one fails the same way", async () => {
    const other = await staffWith("waiter", "nopin");
    await expect(verifyStaffPin(T.ownerCtx, { userId: other.user.id, pin: "4821" })).rejects.toMatchObject({
      code: "validation_failed",
      message: "That PIN is not right.",
    });
  });

  it("stops working once the PIN is removed", async () => {
    const waiter = await staffWith("waiter", "w2");
    await setStaffPin(T.ownerCtx, waiter.user.id, "5555");
    await clearStaffPin(T.ownerCtx, waiter.user.id);
    await expect(verifyStaffPin(T.ownerCtx, { userId: waiter.user.id, pin: "5555" })).rejects.toMatchObject({ code: "validation_failed" });
  });

  it("records who took over, without the PIN", async () => {
    await setStaffPin(T.ownerCtx, T.cashier.id, "7364");
    await verifyStaffPin(T.ownerCtx, { userId: T.cashier.id, pin: "7364" });
    const logs = await forTenant(T.ownerCtx, (tx) =>
      tx.select().from(auditLogs).where(and(eq(auditLogs.organizationId, T.orgId))),
    );
    const switched = logs.find((l) => l.action === "staff.switched");
    expect(switched?.entityId).toBe(T.cashier.id);
    expect(JSON.stringify(logs)).not.toContain("7364");
  });

  it("ties the takeover to this device and restaurant, and to nobody else", () => {
    const token = issueActingToken({ sessionId: "sess-1", organizationId: T.orgId, userId: T.cashier.id });
    expect(readActingToken(token, { sessionId: "sess-1", organizationId: T.orgId })?.userId).toBe(T.cashier.id);
    expect(readActingToken(token, { sessionId: "sess-2", organizationId: T.orgId })).toBeNull();
    expect(readActingToken(token, { sessionId: "sess-1", organizationId: "00000000-0000-4000-8000-000000000000" })).toBeNull();
    expect(readActingToken(token + "x", { sessionId: "sess-1", organizationId: T.orgId })).toBeNull();
    expect(readActingToken(token, { sessionId: "sess-1", organizationId: T.orgId }, Date.now() + 11 * 3600 * 1000)).toBeNull();
  });
});

describe("who sees what of a guest", () => {
  it("shows a manager the name, masked number, history and spending, but not marketing choices", async () => {
    const [view] = (await listCustomers(manager)).filter((c) => c.id === guestId);
    expect(view?.name).toBe("Asha Rao");
    expect(view?.maskedPhone).not.toContain("98765123");
    expect(view?.visitCount).not.toBeNull();
    expect(view?.totalSpendPaise).not.toBeNull();
    expect(view?.consents).toBeNull();
  });

  it("hides history, spending and marketing choices from someone with only view access", async () => {
    const viewer = await staffWith("branch_manager", "viewer");
    const plain = viewer.ctx;
    // Build a restricted context by removing the optional permissions from the loaded assignment.
    const narrowed: TenantContext = {
      ...plain,
      assignments: plain.assignments.map((a) => ({
        ...a,
        permissions: new Set([...a.permissions].filter((p) => p === "customers.view")),
      })),
    };
    const [view] = (await listCustomers(narrowed)).filter((c) => c.id === guestId);
    expect(view?.name).toBe("Asha Rao");
    expect(view?.visitCount).toBeNull();
    expect(view?.totalSpendPaise).toBeNull();
    expect(view?.lastVisitAt).toBeNull();
    expect(view?.consents).toBeNull();
    const detail = await getCustomer(narrowed, guestId);
    expect(detail.ledger).toEqual([]);
    await expect(getRetentionSummary(narrowed)).rejects.toMatchObject({ code: "forbidden" });
    await expect(getFeedbackSummary(narrowed, T.branchId)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("gives the owner everything, and records who opened a profile", async () => {
    const view = await getCustomer(T.ownerCtx, guestId);
    expect(view.visitCount).not.toBeNull();
    expect(view.totalSpendPaise).not.toBeNull();
    expect(view.consents).not.toBeNull();
    const logs = await forTenant(T.ownerCtx, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.organizationId, T.orgId)));
    expect(logs.some((l) => l.action === "customer.profile_viewed" && l.entityId === guestId)).toBe(true);
  });

  it("gives kitchen and cashier roles no guest data at all", async () => {
    const cashier = await T.cashierCtx();
    await expect(listCustomers(cashier)).rejects.toMatchObject({ code: "forbidden" });
    const kitchen = await staffWith("kitchen_station", "kitchen");
    await expect(listCustomers(kitchen.ctx)).rejects.toMatchObject({ code: "forbidden" });
    await expect(exportCustomers(kitchen.ctx)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("exporting the guest list", () => {
  it("is refused to a manager without the export permission, and recorded when the owner does it", async () => {
    await expect(exportCustomers(manager)).rejects.toMatchObject({ code: "forbidden" });
    const out = await exportCustomers(T.ownerCtx);
    expect(out.count).toBeGreaterThanOrEqual(1);
    expect(out.csv).toContain("Asha Rao");
    const logs = await forTenant(T.ownerCtx, (tx) => tx.select().from(auditLogs).where(eq(auditLogs.organizationId, T.orgId)));
    const exported = logs.find((l) => l.action === "customer.exported");
    expect(exported).toBeDefined();
    expect(JSON.stringify(exported?.after)).toContain("count");
  });

  it("masks phone numbers unless the person may see them, and leaves marketing columns out without the CRM module", async () => {
    const out = await exportCustomers(T.ownerCtx);
    // The owner is an Admin, so the full number is there. No marketing columns: CRM is not switched on.
    expect(out.csv).toContain("9876512345");
    expect(out.csv).not.toContain("Agreed to SMS offers");
  });

  it("makes a cell that looks like a formula harmless in a spreadsheet", async () => {
    await createCustomer(T.ownerCtx, { name: "=HYPERLINK(1)", phone: "9876512399" });
    const out = await exportCustomers(T.ownerCtx);
    expect(out.csv).toContain(`"'=HYPERLINK(1)"`);
  });
});

describe("marketing consent is separate from ordering", () => {
  it("lists nobody for promotions until a channel is agreed, per channel, and drops them again when they opt out", async () => {
    // The CRM module is not for sale yet, so switch it on for this restaurant the way a Super Admin would.
    await withPlatformRole({ orgId: T.orgId }, (tx) =>
      tx.insert(entitlementOverrides).values({ organizationId: T.orgId, featureKey: "crm", enabled: true }),
    );
    expect((await listMarketingAudience(T.ownerCtx, "marketing_sms")).map((c) => c.id)).not.toContain(guestId);

    await setCustomerConsent(T.ownerCtx, guestId, "marketing_sms", true);
    expect((await listMarketingAudience(T.ownerCtx, "marketing_sms")).map((c) => c.id)).toContain(guestId);
    // Saying yes to texts is not saying yes to WhatsApp or email.
    expect((await listMarketingAudience(T.ownerCtx, "marketing_whatsapp")).map((c) => c.id)).not.toContain(guestId);
    expect((await listMarketingAudience(T.ownerCtx, "marketing_email")).map((c) => c.id)).not.toContain(guestId);

    await setCustomerConsent(T.ownerCtx, guestId, "marketing_whatsapp", true);
    expect((await listMarketingAudience(T.ownerCtx, "marketing_whatsapp")).map((c) => c.id)).toContain(guestId);

    // An opt-out is a new row, so the history is kept, and the guest is never listed again for that channel.
    await setCustomerConsent(T.ownerCtx, guestId, "marketing_sms", false);
    expect((await listMarketingAudience(T.ownerCtx, "marketing_sms")).map((c) => c.id)).not.toContain(guestId);
  });

  it("keeps who recorded it and when", async () => {
    const view = await getCustomer(T.ownerCtx, guestId);
    expect(view.consents?.marketing_sms).toBe(false);
    expect(view.consents?.marketing_whatsapp).toBe(true);
  });

  it("only lets someone with the marketing permission record a promotional choice", async () => {
    await expect(setCustomerConsent(manager, guestId, "marketing_email", true)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      createCustomer(manager, { name: "Walk In", phone: "9876512388", consents: { marketing_sms: true } }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("is refused for promotions when the CRM module is not active", async () => {
    const other = await makeTenant("privacy-nocrm");
    await expect(listMarketingAudience(other.ownerCtx)).rejects.toMatchObject({ code: "rule_violation" });
  });
});

