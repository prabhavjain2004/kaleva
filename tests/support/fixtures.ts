import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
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
import { withPlatformRole, withScope } from "@/lib/db/scope";
import { entitlementOverrides } from "@/modules/subscriptions";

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
  _options: { plan?: "starter" | "growth" | "enterprise" } = {},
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

/**
 * Switches the CRM add-on on for a restaurant, the way a Super Admin override would. CRM is not for sale yet, and the guest
 * book needs it, so tests that use guests call this first. Safe to call twice.
 */
export async function enableCrm(orgId: string): Promise<void> {
  await withPlatformRole({ orgId }, (tx) =>
    tx.insert(entitlementOverrides).values({ organizationId: orgId, featureKey: "crm", enabled: true }).onConflictDoNothing(),
  );
}

/** Takes the CRM override away again, for a test that needs the restaurant to be without it. */
export async function disableCrm(orgId: string): Promise<void> {
  await withPlatformRole({ orgId }, (tx) =>
    tx.delete(entitlementOverrides).where(and(eq(entitlementOverrides.organizationId, orgId), eq(entitlementOverrides.featureKey, "crm"))),
  );
}

export { forTenant };
