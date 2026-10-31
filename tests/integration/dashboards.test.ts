import { beforeAll, describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import {
  assignPermissionSet,
  createSetFromTemplate,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import {
  createDashboard,
  deleteDashboard,
  getDashboard,
  listDashboards,
  newWidget,
  starterWidgets,
  updateDashboard,
} from "@/modules/dashboards";
import { createMembership } from "@/modules/tenancy";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/**
 * Custom dashboards (braindump A141). A shared dashboard is read by everyone with the stakeholder overview and changed by
 * Admins only. A private one is seen and changed by its owner alone, in the service and again in the database policy.
 */
const harness = withTestDatabase();
let T: Tenant;
let other: Tenant;
let viewer: TenantContext;
let viewerTwo: TenantContext;
let cashier: TenantContext;

async function staffWith(label: string, templateKey: string): Promise<TenantContext> {
  const person = await makeUser(label);
  await withScope({ orgId: T.orgId, userId: T.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: person.id, organizationId: T.orgId, kind: "staff" }),
  );
  const set = await createSetFromTemplate(T.ownerCtx, templateKey);
  await assignPermissionSet(T.ownerCtx, person.id, { permissionSetId: set.id, allBranches: true, branchIds: [] });
  return (await loadTenantContext({ userId: person.id, orgId: T.orgId })) as TenantContext;
}

beforeAll(async () => {
  harness.db();
  T = await makeTenant("dash");
  other = await makeTenant("dash-other");
  // Both viewers hold `business.view` through the Owner (view only) template.
  viewer = await staffWith("dash-viewer", "owner_view");
  viewerTwo = await staffWith("dash-viewer-two", "area_manager");
  cashier = await T.cashierCtx();
}, 240_000);

describe("dashboards", () => {
  it("an Admin shares a dashboard; viewers can open it but not change or delete it", async () => {
    const made = await createDashboard(T.ownerCtx, { name: "Weekly review", visibility: "shared", widgets: starterWidgets() });
    const seen = await listDashboards(viewer);
    const row = seen.find((d) => d.id === made.id);
    expect(row).toMatchObject({ name: "Weekly review", visibility: "shared", canEdit: false, mine: false });
    expect(row?.widgets.length).toBe(starterWidgets().length);
    await expect(updateDashboard(viewer, made.id, { name: "Mine now", visibility: "shared", widgets: [] })).rejects.toMatchObject({ code: "forbidden" });
    await expect(deleteDashboard(viewer, made.id)).rejects.toMatchObject({ code: "forbidden" });
    expect((await getDashboard(T.ownerCtx, made.id)).canEdit).toBe(true);
    await updateDashboard(T.ownerCtx, made.id, { name: "Weekly review 2", visibility: "shared", widgets: [newWidget("live")] });
    expect((await getDashboard(viewer, made.id)).name).toBe("Weekly review 2");
  });

  it("only an Admin can share one, and a person's private dashboard is theirs alone", async () => {
    await expect(createDashboard(viewer, { name: "For everyone", visibility: "shared", widgets: [] })).rejects.toMatchObject({ code: "forbidden" });
    const mine = await createDashboard(viewer, { name: "My morning check", visibility: "private", widgets: [newWidget("kpi")] });
    expect((await listDashboards(viewer)).some((d) => d.id === mine.id && d.canEdit && d.mine)).toBe(true);
    // Another viewer and even the Admin cannot see or change it.
    expect((await listDashboards(viewerTwo)).some((d) => d.id === mine.id)).toBe(false);
    expect((await listDashboards(T.ownerCtx)).some((d) => d.id === mine.id)).toBe(false);
    await expect(getDashboard(T.ownerCtx, mine.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(updateDashboard(viewerTwo, mine.id, { name: "Hijack", visibility: "private", widgets: [] })).rejects.toMatchObject({ code: "not_found" });
    await expect(deleteDashboard(T.ownerCtx, mine.id)).rejects.toMatchObject({ code: "not_found" });
    await updateDashboard(viewer, mine.id, { name: "My evening check", visibility: "private", widgets: [newWidget("trend")] });
    expect((await getDashboard(viewer, mine.id)).name).toBe("My evening check");
    await deleteDashboard(viewer, mine.id);
    expect((await listDashboards(viewer)).some((d) => d.id === mine.id)).toBe(false);
  });

  it("a dashboard keeps its audience once made", async () => {
    const made = await createDashboard(viewer, { name: "Keeps private", visibility: "private", widgets: [] });
    await expect(updateDashboard(viewer, made.id, { name: "Keeps private", visibility: "shared", widgets: [] })).rejects.toBeTruthy();
  });

  it("someone without the stakeholder overview cannot use dashboards", async () => {
    await expect(listDashboards(cashier)).rejects.toMatchObject({ code: "forbidden" });
    await expect(createDashboard(cashier, { name: "Nope", visibility: "private", widgets: [] })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses widgets the catalogue does not know, and corrects a size a widget does not allow", async () => {
    await expect(
      createDashboard(viewer, { name: "Bad", visibility: "private", widgets: [{ id: "w1", type: "run_sql", size: "large" }] }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await expect(
      createDashboard(viewer, { name: "Twins", visibility: "private", widgets: [newWidget("kpi"), newWidget("kpi", [])] }),
    ).rejects.toMatchObject({ code: "validation_failed" });
    await expect(createDashboard(viewer, { name: "   ", visibility: "private", widgets: [] })).rejects.toMatchObject({ code: "validation_failed" });
    const made = await createDashboard(viewer, {
      name: "Sizes",
      visibility: "private",
      widgets: [{ id: "w1", type: "outlet_table", size: "small" }],
    });
    expect((await getDashboard(viewer, made.id)).widgets[0]).toMatchObject({ type: "outlet_table", size: "large" });
  });

  it("keeps another restaurant's dashboards out", async () => {
    const theirs = await createDashboard(other.ownerCtx, { name: "Their numbers", visibility: "shared", widgets: [] });
    expect((await listDashboards(T.ownerCtx)).some((d) => d.id === theirs.id)).toBe(false);
    await expect(getDashboard(T.ownerCtx, theirs.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(deleteDashboard(T.ownerCtx, theirs.id)).rejects.toMatchObject({ code: "not_found" });
  });
});
