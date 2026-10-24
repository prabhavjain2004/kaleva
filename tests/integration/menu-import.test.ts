import { beforeAll, describe, expect, it } from "vitest";
import {
  assignPermissionSet,
  createPermissionSet,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import {
  applyMenuImport,
  exportMenuCsv,
  getBuilderMenu,
  getPreviewMenu,
  guestVisible,
  listMenuHistory,
  previewMenuImport,
  setSoldOut,
  setItemStatus,
  setSoldOutEverywhere,
  setVariantPrice,
  templateCsv,
} from "@/modules/menu";
import { addTaxRate } from "@/modules/taxes";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let cashier: TenantContext;
let manager: TenantContext;
let editor: TenantContext;

const HEADER =
  "category,subcategory,item,description,dietary_mark,variant,price,tax_rate,kitchen_counter,extras,image";

async function expectApp(promise: Promise<unknown>, code: string, message?: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    if (message) expect((e as AppError).message).toMatch(message);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

const snapshot = async () => {
  const m = await getBuilderMenu(A.ownerCtx);
  return { categories: m.categories.length, items: m.items.length, groups: m.groups.length };
};

beforeAll(async () => {
  harness.db();
  A = await makeTenant("import-a");
  cashier = await A.cashierCtx();
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await addTaxRate(A.ownerCtx, { name: "GST 18%", ratePercent: 18 });
  const staff = await makeUser("import-manager");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: staff.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, staff.id, {
    permissionSetId: A.sets["branch_manager"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  manager = (await loadTenantContext({ userId: staff.id, orgId: A.orgId })) as TenantContext;

  // Someone who may edit the whole menu but may not publish it.
  const editorUser = await makeUser("import-editor");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: editorUser.id, organizationId: A.orgId, kind: "staff" }),
  );
  const editorSet = await createPermissionSet(A.ownerCtx, {
    name: "Menu editor",
    description: "Edits the menu, cannot publish it.",
    permissions: ["menu.manage"],
  });
  await assignPermissionSet(A.ownerCtx, editorUser.id, {
    permissionSetId: editorSet.id,
    allBranches: true,
    branchIds: [],
  });
  editor = (await loadTenantContext({ userId: editorUser.id, orgId: A.orgId })) as TenantContext;
}, 180_000);

describe("import: check first, then apply (Tech_3.5.2)", () => {
  it("shows what a file would do and writes nothing", async () => {
    const before = await snapshot();
    const plan = await previewMenuImport(A.ownerCtx, templateCsv());
    expect(plan).toMatchObject({
      ok: true,
      errors: [],
      itemCount: 3,
      summary: {
        newCategories: 3,
        newItems: 3,
        newPublished: 3,
        needsPrice: 0,
        updatedItems: 0,
        sizes: 4,
        newGroups: 2,
        updatedGroups: 0,
      },
    });
    expect(await snapshot()).toEqual(before);
  });

  it("imports the file and publishes the new dishes, with sizes and extras", async () => {
    const plan = await applyMenuImport(A.ownerCtx, templateCsv());
    expect(plan.ok).toBe(true);
    expect(plan.summary).toMatchObject({ newItems: 3, newPublished: 3, needsPrice: 0 });
    const menu = await getBuilderMenu(A.ownerCtx);
    const names = (ids: string[]) => ids.map((id) => menu.groups.find((g) => g.id === id)?.name);
    const cat = (id: string) => menu.categories.find((c) => c.id === id);
    expect(
      menu.categories
        .map((c) => [c.name, c.parentId ? cat(c.parentId)?.name : null, c.status])
        .sort(),
    ).toEqual([
      ["Mains", null, "published"],
      ["Starters", null, "published"],
      ["Tandoor", "Starters", "published"],
    ]);
    const tikka = menu.items.find((i) => i.name === "Paneer Tikka")!;
    expect(tikka).toMatchObject({
      status: "published",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      stationKey: "kitchen",
    });
    expect(cat(tikka.categoryId)?.name).toBe("Tandoor");
    expect(tikka.variants.map((v) => [v.name, v.pricePaise, v.isDefault])).toEqual([
      ["Half", 18000, true],
      ["Full", 32000, false],
    ]);
    expect(names(tikka.groupIds)).toEqual(["Dips"]);
    const dips = menu.groups.find((g) => g.name === "Dips")!;
    expect(dips).toMatchObject({ minSelect: 0, maxSelect: 2 });
    expect(dips.modifiers.map((m) => [m.name, m.priceDeltaPaise])).toEqual([
      ["Mint chutney", 1000],
      ["Garlic dip", 2000],
    ]);
    expect(menu.items.find((i) => i.name === "Butter Chicken")).toMatchObject({
      dietaryMark: "non_veg",
    });
    expect(menu.items.find((i) => i.name === "Butter Chicken")?.variants[0]?.pricePaise).toBe(
      38050,
    );
  });

  it("updates the same dishes when the file is imported again, without duplicates", async () => {
    const before = await snapshot();
    const tikkaBefore = (await getBuilderMenu(A.ownerCtx)).items.find(
      (i) => i.name === "Paneer Tikka",
    )!;
    const plan = await applyMenuImport(A.ownerCtx, templateCsv());
    expect(plan.summary).toMatchObject({
      newCategories: 0,
      newItems: 0,
      updatedItems: 3,
      sizesRemoved: 0,
      newGroups: 0,
      updatedGroups: 0,
    });
    expect(await snapshot()).toEqual(before);
    const tikkaAfter = (await getBuilderMenu(A.ownerCtx)).items.find(
      (i) => i.name === "Paneer Tikka",
    )!;
    expect(tikkaAfter.id).toBe(tikkaBefore.id);
    expect(tikkaAfter.variants.map((v) => v.id)).toEqual(tikkaBefore.variants.map((v) => v.id));
  });

  it("changes a price in place and removes a size that is no longer in the file", async () => {
    const csv = [
      HEADER,
      'Starters,Tandoor,Paneer Tikka,Smoky cottage cheese,veg,Full,350,GST 5%,kitchen,"Dips [0-2]: Mint chutney +10 | Garlic dip +20 | Beetroot dip +15",',
    ].join("\n");
    const tikka = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Paneer Tikka")!;
    const fullId = tikka.variants.find((v) => v.name === "Full")!.id;
    const plan = await previewMenuImport(A.ownerCtx, csv);
    expect(plan.summary).toMatchObject({
      updatedItems: 1,
      sizesRemoved: 1,
      updatedGroups: 1,
      sharedGroupsChanged: [{ name: "Dips", usedBy: 1 }],
    });
    await applyMenuImport(A.ownerCtx, csv);
    const after = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Paneer Tikka")!;
    expect(after.variants.map((v) => [v.name, v.pricePaise])).toEqual([["Full", 35000]]);
    expect(after.variants[0]?.id).toBe(fullId);
    expect(
      (await getBuilderMenu(A.ownerCtx)).groups.find((g) => g.name === "Dips")?.modifiers,
    ).toHaveLength(3);
  });

  it("keeps a size sold out when the file is imported again", async () => {
    const dal = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Dal Makhani")!;
    const regular = dal.variants[0]!;
    await setSoldOutEverywhere(A.ownerCtx, { variantId: regular.id }, true);
    await applyMenuImport(
      A.ownerCtx,
      [HEADER, "Mains,,Dal Makhani,,veg,Regular,270,GST 5%,kitchen,,"].join("\n"),
    );
    const after = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Dal Makhani")!;
    expect(after.variants[0]).toMatchObject({
      id: regular.id,
      pricePaise: 27000,
      available: false,
    });
    await setSoldOutEverywhere(A.ownerCtx, { variantId: regular.id }, false);
    await applyMenuImport(A.ownerCtx, templateCsv());
  });

  it("imports nothing when one row is bad, and says which row", async () => {
    const before = await snapshot();
    const csv = [
      HEADER,
      "Desserts,,Kulfi,,veg,Regular,90,GST 5%,kitchen,,",
      "Desserts,,Falooda,,veg,Regular,,GST 5%,kitchen,,",
      "Desserts,,Jalebi,,veg,Regular,60,GST 5%,kitchen,,",
    ].join("\n");
    const plan = await previewMenuImport(A.ownerCtx, csv);
    expect(plan.ok).toBe(false);
    expect(plan.errors).toEqual([{ row: 3, column: "price", message: "price is missing." }]);
    await expectApp(
      applyMenuImport(A.ownerCtx, csv),
      "validation_failed",
      /^Row 3: price is missing/,
    );
    expect(await snapshot()).toEqual(before);
  });

  it("stops before writing anything when a later row has a name that is too long", async () => {
    const before = await snapshot();
    const long = "x".repeat(130);
    const csv = [
      HEADER,
      "Snacks,,Samosa,,veg,Regular,20,GST 5%,kitchen,,",
      `Snacks,,${long},,veg,Regular,20,GST 5%,kitchen,,`,
    ].join("\n");
    await expectApp(applyMenuImport(A.ownerCtx, csv), "validation_failed", /^Row 3/);
    expect(await snapshot()).toEqual(before);
  });

  it("does not duplicate categories when two imports run at once", async () => {
    const csv = [
      HEADER,
      "Beverages,Hot,Chai,,veg,Cup,20,GST 5%,kitchen,,",
      "Beverages,Cold,Lassi,,veg,Glass,60,GST 5%,kitchen,,",
    ].join("\n");
    const results = await Promise.all([
      applyMenuImport(A.ownerCtx, csv),
      applyMenuImport(A.ownerCtx, csv),
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    const menu = await getBuilderMenu(A.ownerCtx);
    expect(menu.categories.filter((c) => c.name === "Beverages")).toHaveLength(1);
    expect(menu.items.filter((i) => i.name === "Chai")).toHaveLength(1);
  });

  it("refuses people who cannot change the whole menu", async () => {
    await expectApp(previewMenuImport(cashier, templateCsv()), "forbidden");
    await expectApp(applyMenuImport(manager, templateCsv()), "forbidden");
  });
});

describe("export (Tech_3.5.3)", () => {
  it("writes the menu in the import format and imports back unchanged", async () => {
    const csv = await exportMenuCsv(A.ownerCtx);
    expect(csv.split("\r\n")[0]).toBe(HEADER);
    expect(csv).toContain("Paneer Tikka");
    const before = await snapshot();
    const plan = await previewMenuImport(A.ownerCtx, csv);
    expect(plan.ok).toBe(true);
    expect(plan.summary).toMatchObject({
      newCategories: 0,
      newItems: 0,
      newGroups: 0,
      updatedGroups: 0,
      sizesRemoved: 0,
    });
    await applyMenuImport(A.ownerCtx, csv);
    expect(await snapshot()).toEqual(before);
  });

  it("protects spreadsheets from formulas and still imports them back", async () => {
    const csv = [
      HEADER,
      'Mains,,Evil,"=HYPERLINK(""http://x"")",veg,Regular,10,GST 5%,kitchen,,',
    ].join("\n");
    await applyMenuImport(A.ownerCtx, csv);
    const out = await exportMenuCsv(A.ownerCtx);
    expect(out).toContain("'=HYPERLINK");
    await applyMenuImport(A.ownerCtx, out);
    const item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Evil")!;
    expect(item.description).toBe('=HYPERLINK("http://x")');
  });

  it("lets anyone with the menu view permission export", async () => {
    expect((await exportMenuCsv(manager)).length).toBeGreaterThan(50);
    await expectApp(exportMenuCsv(cashier), "forbidden");
  });
});

describe("history (Tech_3.4.3, UX_3.4.2)", () => {
  it("lists who changed what, newest first, in plain words", async () => {
    const page = await listMenuHistory(A.ownerCtx, { limit: 5 });
    expect(page.items.length).toBe(5);
    expect(page.nextCursor).toBeTruthy();
    const times = page.items.map((i) => i.createdAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(page.items[0]).toMatchObject({
      actorName: expect.stringContaining("Test import-a-owner"),
    });
    expect(page.items.every((i) => i.label.length > 0)).toBe(true);
    const next = await listMenuHistory(A.ownerCtx, { limit: 5, cursor: page.nextCursor as string });
    expect(next.items[0]?.id).not.toBe(page.items[0]?.id);
    const imports = await listMenuHistory(A.ownerCtx, { entityType: "import", limit: 50 });
    expect(imports.items.every((i) => i.label === "Imported from a file")).toBe(true);
    expect(imports.items.length).toBeGreaterThan(0);
  });

  it("hides changes at other outlets from an outlet manager", async () => {
    const item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Dal Makhani")!;
    await setVariantPrice(A.ownerCtx, A.secondBranchId, item.variants[0]!.id, {
      pricePaise: 27000,
    });
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, true);
    const ownerView = await listMenuHistory(A.ownerCtx, { entityId: item.id, limit: 50 });
    expect(ownerView.items.map((i) => i.action)).toEqual(
      expect.arrayContaining(["outlet_price", "sold_out"]),
    );
    const mine = await listMenuHistory(manager, { entityId: item.id, limit: 50 });
    expect(mine.items.map((i) => i.action)).toContain("sold_out");
    expect(mine.items.map((i) => i.action)).not.toContain("outlet_price");
    await expectApp(listMenuHistory(cashier), "forbidden");
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, false);
  });
});

describe("staff preview (Tech_3.4.2)", () => {
  it("shows drafts to staff that guests never see", async () => {
    const dal = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === "Dal Makhani")!;
    await setItemStatus(A.ownerCtx, dal.id, "draft");
    const preview = await getPreviewMenu(A.ownerCtx, A.branchId);
    expect(preview.branchName).toBeTruthy();
    expect(preview.menu.items.length).toBeGreaterThan(3);
    expect(preview.menu.items.find((i) => i.id === dal.id)?.published).toBe(false);
    const visible = guestVisible(preview.menu).items.map((i) => i.name);
    expect(visible).not.toContain("Dal Makhani");
    expect(visible).toContain("Paneer Tikka");
    await setItemStatus(A.ownerCtx, dal.id, "published");
  });

  it("is limited to outlets the person can see", async () => {
    await getPreviewMenu(manager, A.branchId);
    await expectApp(getPreviewMenu(manager, A.secondBranchId), "forbidden");
    await expectApp(getPreviewMenu(cashier, A.branchId), "forbidden");
    await expectApp(
      getPreviewMenu(A.ownerCtx, "00000000-0000-7000-8000-000000000001"),
      "not_found",
    );
  });
});

describe("publishing what an import adds (A82)", () => {
  const find = async (name: string) =>
    (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.name === name)!;

  it("leaves new dishes as drafts for someone who may not publish", async () => {
    const csv = [HEADER, "Chef specials,,Truffle Pasta,,veg,Regular,420,GST 5%,kitchen,,"].join(
      "\n",
    );
    const plan = await applyMenuImport(editor, csv);
    expect(plan.summary).toMatchObject({ newItems: 1, newPublished: 0, needsPrice: 0 });
    expect((await find("Truffle Pasta")).status).toBe("draft");
  });

  it("publishes a new dish that has a price, for someone who may", async () => {
    const csv = [HEADER, "Chef specials,,Garlic Naan,,veg,Regular,60,GST 5%,kitchen,,"].join("\n");
    const plan = await applyMenuImport(A.ownerCtx, csv);
    expect(plan.summary).toMatchObject({ newItems: 1, newPublished: 1, needsPrice: 0 });
    expect((await find("Garlic Naan")).status).toBe("published");
    const preview = await getPreviewMenu(A.ownerCtx, A.branchId);
    expect(guestVisible(preview.menu).items.map((i) => i.name)).toContain("Garlic Naan");
  });

  it("keeps a new dish with a zero price as a draft and says so", async () => {
    const csv = [HEADER, "Chef specials,,Tasting Spoon,,veg,Regular,0,GST 5%,kitchen,,"].join("\n");
    const plan = await applyMenuImport(A.ownerCtx, csv);
    expect(plan.summary).toMatchObject({ newItems: 1, newPublished: 0, needsPrice: 1 });
    expect((await find("Tasting Spoon")).status).toBe("draft");
  });

  it("does not publish or hide a dish that already exists", async () => {
    const naan = await find("Garlic Naan");
    await setItemStatus(A.ownerCtx, naan.id, "draft");
    const csv = [HEADER, "Chef specials,,Garlic Naan,,veg,Regular,65,GST 5%,kitchen,,"].join("\n");
    const plan = await applyMenuImport(A.ownerCtx, csv);
    expect(plan.summary).toMatchObject({ newItems: 0, updatedItems: 1, newPublished: 0 });
    const after = await find("Garlic Naan");
    expect(after.status).toBe("draft");
    expect(after.variants[0]?.pricePaise).toBe(6500);
  });
});
