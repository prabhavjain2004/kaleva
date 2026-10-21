import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import {
  inviteTeamMember,
  listTeam,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { operationRegistry } from "@/lib/http/pipeline";
import { REGISTRY, type Fixture } from "./registry";
import { makeTenant, uniqueEmail } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Tenant-isolation suite (Tech_1.3.5, HLD_1.3.3). Seeds two tenants, then for every registered
 * operation tries tenant B's credentials against tenant A's identifiers and expects a refusal.
 * It also fails when an operation exists without a registry entry, so a new endpoint cannot
 * be merged without its negative test.
 */
const harness = withTestDatabase();
let fixture: Fixture;

beforeAll(async () => {
  harness.db();
  // Importing the module indexes registers their services; operations in the app are loaded below.
  await import("@/modules/access");
  await import("@/modules/tenancy");
  await import("@/modules/onboarding");
  await import("@/modules/platform");
  await loadAppOperations();
  const A = await makeTenant("isoa");
  const B = await makeTenant("isob");
  const invite = await inviteTeamMember(A.ownerCtx, {
    email: uniqueEmail("isolation-invitee"),
    kind: "staff",
    permissionSetId: A.sets["waiter"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  const aAssignmentId = (await listTeam(A.ownerCtx)).members.find((m) => m.userId === A.cashier.id)
    ?.assignments[0]?.id as string;
  fixture = {
    A,
    B,
    bCtx: (await loadTenantContext({ userId: B.owner.id, orgId: B.orgId })) as TenantContext,
    aSetId: A.sets["cashier"] as string,
    aAssignmentId,
    aInvitation: { id: invite.invitationId, token: invite.token },
  };
}, 180_000);

/** Loads every Server Action and Route Handler file so that the operations they define are registered. */
async function loadAppOperations(): Promise<void> {
  const root = join(process.cwd(), "src", "app");
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/(^|[\\/])(actions|route)\.ts$/.test(full)) files.push(full);
    }
  };
  walk(root);
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (!/pipeline|staffAction|defineService|registerOperation/.test(text)) continue;
    await import(/* @vite-ignore */ file);
  }
}

describe("registry", () => {
  it("lists every registered operation, and nothing stale", () => {
    const registered = [...operationRegistry.keys()].sort();
    const listed = Object.keys(REGISTRY).sort();
    const missing = registered.filter((n) => !listed.includes(n));
    const stale = listed.filter((n) => !registered.includes(n));
    expect({ missing, stale }).toEqual({ missing: [], stale: [] });
  });

  it("gives every tenant-scoped operation a negative test, and every exemption a reason", () => {
    for (const [name, entry] of Object.entries(REGISTRY)) {
      const meta = operationRegistry.get(name);
      if (!meta) continue;
      if (meta.tenantScoped)
        expect(entry.negative, `${name} needs a cross-tenant negative test`).toBeTypeOf("function");
      else expect(entry.exempt ?? entry.negative, `${name} needs a reason or a test`).toBeTruthy();
    }
  });
});

describe("cross-tenant negative tests", () => {
  const names = Object.keys(REGISTRY).sort();
  it.each(names)(
    "%s",
    async (name) => {
      const entry = REGISTRY[name];
      if (!entry?.negative) return;
      await entry.negative(fixture);
    },
    60_000,
  );
});
