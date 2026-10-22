import { randomBytes } from "node:crypto";
import { createVerifiedAccount } from "@/modules/identity";
import { createOrganization } from "@/modules/onboarding";
import {
  assignPermissionSet,
  listPermissionSets,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { forTenant } from "@/modules/access";
import { createBranchRow } from "@/modules/tenancy";
import { setUpNewOutlet } from "@/modules/outlets";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { changeSubscriptionPlan } from "@/modules/subscriptions";

/** Test fixtures: tenants made through the real services, in the per-test schema. */
export const PASSWORD = "correct horse battery staple";

export function uniqueEmail(label: string): string {
  return `${label}-${randomBytes(4).toString("hex")}@example.test`;
}

export async function makeUser(
  label: string,
): Promise<{ id: string; email: string; name: string }> {
  const email = uniqueEmail(label);
  const name = `Test ${label}`;
  const { id } = await createVerifiedAccount({ name, email, password: PASSWORD });
  return { id, email, name };
}

export type Tenant = {
  label: string;
  orgId: string;
  branchId: string;
  secondBranchId: string;
  owner: { id: string; email: string };
  ownerCtx: TenantContext;
  /** A staff member with the Cashier access level on the first outlet only. */
  cashier: { id: string; email: string };
  cashierCtx: () => Promise<TenantContext>;
  sets: Record<string, string>;
};

/** A restaurant with an Owner, two outlets and a Cashier, built the way the product builds them. */
export async function makeTenant(
  label: string,
  options: { plan?: "starter" | "growth" | "enterprise" } = {},
): Promise<Tenant> {
  const owner = await makeUser(`${label}-owner`);
  const { organizationId, branchId } = await createOrganization(owner.id, {
    name: `Restaurant ${label}`,
  });
  const ownerCtx = (await loadTenantContext({
    userId: owner.id,
    orgId: organizationId,
  })) as TenantContext;
  const second = await withScope(
    { orgId: organizationId, userId: owner.id, branchIds: "*" },
    async (tx) => {
      const branch = await createBranchRow(tx, { organizationId, name: `${label} second outlet` });
      await setUpNewOutlet(tx, organizationId, { id: branch.id, name: `${label} second outlet` });
      return branch;
    },
  );
  // Fixture tenants get a plan with room to grow so tests of other areas are not stopped by plan limits.
  // Tests of the limits themselves ask for the starter plan.
  const plan = options.plan ?? "enterprise";
  if (plan !== "starter") {
    await changeSubscriptionPlan(ownerCtx, { planSlug: plan, billingCycle: "monthly" });
  }
  const sets = Object.fromEntries(
    (await listPermissionSets(ownerCtx)).map((s) => [s.templateKey ?? s.name, s.id]),
  );
  const cashier = await makeUser(`${label}-cashier`);
  await withScope({ orgId: organizationId, userId: owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: cashier.id, organizationId, kind: "staff" }),
  );
  await assignPermissionSet(ownerCtx, cashier.id, {
    permissionSetId: sets["cashier"] as string,
    allBranches: false,
    branchIds: [branchId],
  });
  return {
    label,
    orgId: organizationId,
    branchId,
    secondBranchId: second.id,
    owner,
    ownerCtx,
    cashier,
    cashierCtx: async () =>
      (await loadTenantContext({ userId: cashier.id, orgId: organizationId })) as TenantContext,
    sets: sets as Record<string, string>,
  };
}

export { forTenant };
