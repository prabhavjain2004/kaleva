import { describe, expect, it } from "vitest";
import type { PermissionId } from "@/modules/access";
import type { AssignmentScope, TenantContext } from "@/modules/access";
import { PERMISSION_TEMPLATES } from "@/modules/access";
import { billPermissionsFor } from "./bill-permissions";

const BRANCH = "b1";

function ctxFor(key: string): TenantContext {
  const t = PERMISSION_TEMPLATES.find((x) => x.key === key);
  if (!t) throw new Error(`no template ${key}`);
  const assignment: AssignmentScope = {
    assignmentId: "a1",
    permissionSetId: "s1",
    permissions: new Set(t.permissions as PermissionId[]),
    limits: t.limits,
    allBranches: false,
    branchIds: [BRANCH],
    stationIds: [],
  };
  return { userId: "u1", orgId: "o1", kind: "staff", isOwner: false, assignments: [assignment] };
}

const admin: TenantContext = { userId: "u2", orgId: "o1", kind: "admin", isOwner: true, assignments: [] };

describe("billPermissionsFor (issue #73), built from the real access-level templates", () => {
  it("gives a waiter nothing to press on a bill", () => {
    expect(Object.values(billPermissionsFor(ctxFor("waiter"), BRANCH)).some(Boolean)).toBe(false);
  });

  it("gives a cashier payment, online payment and discount, but not comp, void or refund", () => {
    expect(billPermissionsFor(ctxFor("cashier"), BRANCH)).toMatchObject({
      recordPayment: true,
      payOnline: true,
      applyDiscount: true,
      comp: false,
      voidLine: false,
      voidBill: false,
      refund: false,
    });
  });

  it("gives a branch manager payment, discount, comp and void, and refund only if the template holds it", () => {
    const flags = billPermissionsFor(ctxFor("branch_manager"), BRANCH);
    expect(flags).toMatchObject({ recordPayment: true, applyDiscount: true, comp: true, voidLine: true, voidBill: true });
    const holdsRefund = PERMISSION_TEMPLATES.find((t) => t.key === "branch_manager")!.permissions.includes("refunds.issue");
    expect(flags.refund).toBe(holdsRefund);
  });

  it("gives an Admin everything", () => {
    expect(Object.values(billPermissionsFor(admin, BRANCH)).every(Boolean)).toBe(true);
  });

  it("gives nothing for an outlet the person is not assigned to", () => {
    expect(Object.values(billPermissionsFor(ctxFor("cashier"), "other-branch")).some(Boolean)).toBe(false);
  });
});
