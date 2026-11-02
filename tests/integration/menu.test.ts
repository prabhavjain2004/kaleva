import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { assignPermissionSet, type TenantContext } from "@/modules/access";
import { listAuditLogs } from "@/modules/audit";
import {
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  deleteCategory,
  deleteGroup,
  deleteItem,
  detachGroup,
  duplicateItem,
  getBuilderMenu,
  moveItems,
  renameCategory,
  reorderCategories,
  reorderItemGroups,
  reorderItems,
  setCategoryStatus,
  setItemStatus,
  updateGroup,
  updateItem,
} from "@/modules/menu";
import { createStation } from "@/modules/stations";
import { addTaxRate } from "@/modules/taxes";
import { forTenant } from "@/modules/access";
import { AppError } from "@/lib/errors";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { auditLogs, itemVariants } from "../support/tables";
import { withScope } from "@/lib/db/scope";
import { createMembership } from "@/modules/tenancy";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let manager: TenantContext; // menu.manage on the first outlet only
let cashier: TenantContext;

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

async function expectField(promise: Promise<unknown>, field: string, message: RegExp) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("validation_failed");
    expect((e as AppError).fields?.[field]?.join(" ")).toMatch(message);
    return;
  }
  throw new Error("expected a validation error");
}

const tikka = (categoryId: string, extra: Record<string, unknown> = {}) => ({
  categoryId,
  name: "Paneer Tikka",
  dietaryMark: "veg" as const,
  taxRateName: "GST 5%",
  stationKey: "kitchen",
  variants: [
    { name: "Half", pricePaise: 18000 },
    { name: "Full", pricePaise: 32000 },
  ],
  ...extra,
});

beforeAll(async () => {
  harness.db();
  A = await makeTenant("menu-a");
  B = await makeTenant("menu-b");
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await addTaxRate(B.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  cashier = await A.cashierCtx();
  const staff = await makeUser("menu-manager");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: staff.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, staff.id, {
    permissionSetId: A.sets["branch_manager"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  const { loadTenantContext } = await import("@/modules/access");
  manager = (await loadTenantContext({ userId: staff.id, orgId: A.orgId })) as TenantContext;
}, 180_000);

describe("categories (Tech_3.1.1)", () => {
  it("creates, nests one level, renames, orders and deletes only when empty", async () => {
    const starters = await createCategory(A.ownerCtx, { name: "Starters" });
    const mains = await createCategory(A.ownerCtx, { name: "Mains" });
    const tandoor = await createCategory(A.ownerCtx, { name: "Tandoor", parentId: starters.id });
    expect(starters.status).toBe("published");
    expect(mains.sortOrder).toBeGreaterThan(starters.sortOrder);
    expect(tandoor.parentId).toBe(starters.id);
    await expectApp(
      createCategory(A.ownerCtx, { name: "Too deep", parentId: tandoor.id }),
      "rule_violation",
      /one level/,
    );
    await expectField(createCategory(A.ownerCtx, { name: "   " }), "name", /name/i);

    expect((await renameCategory(A.ownerCtx, mains.id, "Main courses")).name).toBe("Main courses");

    await reorderCategories(A.ownerCtx, null, [mains.id, starters.id]);
    const menu = await getBuilderMenu(A.ownerCtx);
    const top = menu.categories.filter((c) => c.parentId === null).map((c) => c.name);
    expect(top).toEqual(["Main courses", "Starters"]);
    // A reorder must name exactly the siblings.
    await expectApp(reorderCategories(A.ownerCtx, null, [mains.id]), "conflict");
    await expectApp(reorderCategories(A.ownerCtx, null, [mains.id, mains.id]), "validation_failed");

    await expectApp(deleteCategory(A.ownerCtx, starters.id), "rule_violation", /first/);
    await deleteCategory(A.ownerCtx, tandoor.id);
    await deleteCategory(A.ownerCtx, starters.id);
    await deleteCategory(A.ownerCtx, mains.id);
  });
});

describe("items and variants (Tech_3.1.2, Tech_3.1.3)", () => {
  let categoryId: string;
  beforeAll(async () => {
    categoryId = (await createCategory(A.ownerCtx, { name: "Starters for items" })).id;
  });

  it("creates an item with one default variant and the required attributes", async () => {
    const item = await createItem(
      A.ownerCtx,
      tikka(categoryId, {
        spiceLevel: 2,
        allergens: "Milk",
        prepMinutes: 15,
        description: " Smoky ",
      }),
    );
    expect(item).toMatchObject({
      name: "Paneer Tikka",
      dietaryMark: "veg",
      spiceLevel: 2,
      allergens: "Milk",
      prepMinutes: 15,
      description: "Smoky",
      status: "draft",
      taxRateName: "GST 5%",
    });
    expect(item.variants.map((v) => [v.name, v.pricePaise, v.isDefault])).toEqual([
      ["Half", 18000, true],
      ["Full", 32000, false],
    ]);
  });

  it("rejects a missing mark, no price, an unknown tax rate or counter, and an unknown category", async () => {
    await expectField(
      createItem(A.ownerCtx, tikka(categoryId, { dietaryMark: "vegan" })),
      "dietaryMark",
      /veg/i,
    );
    await expectField(
      createItem(A.ownerCtx, tikka(categoryId, { variants: [] })),
      "variants",
      /price/i,
    );
    await expectField(
      createItem(A.ownerCtx, tikka(categoryId, { variants: [{ name: "Half", pricePaise: 1.5 }] })),
      "variants.0.pricePaise",
      /rupees/i,
    );
    await expectField(
      createItem(A.ownerCtx, tikka(categoryId, { taxRateName: "GST 99%" })),
      "taxRateName",
      /tax rate/i,
    );
    await expectField(
      createItem(A.ownerCtx, tikka(categoryId, { stationKey: "nowhere" })),
      "stationKey",
      /counter/i,
    );
    await expectField(
      createItem(A.ownerCtx, tikka("00000000-0000-7000-8000-000000000001")),
      "categoryId",
      /category/i,
    );
  });

  it("updates sizes in place, keeping ids, and keeps exactly one default", async () => {
    const item = await createItem(A.ownerCtx, tikka(categoryId, { name: "Sizes" }));
    const [half, full] = item.variants;
    const updated = await updateItem(A.ownerCtx, item.id, {
      variants: [
        { id: full!.id, name: "Full", pricePaise: 35000 },
        { id: half!.id, name: "Half", pricePaise: 19000 },
        { name: "Quarter", pricePaise: 10000 },
      ],
    });
    expect(updated.variants.map((v) => [v.name, v.pricePaise, v.isDefault])).toEqual([
      ["Full", 35000, true],
      ["Half", 19000, false],
      ["Quarter", 10000, false],
    ]);
    expect(updated.variants[0]?.id).toBe(full!.id);
    const defaults = await forTenant(A.ownerCtx, (tx) =>
      tx
        .select()
        .from(itemVariants)
        .where(and(eq(itemVariants.itemId, item.id), eq(itemVariants.isDefault, true))),
    );
    expect(defaults).toHaveLength(1);
    // A variant of another dish cannot be smuggled in.
    const other = await createItem(A.ownerCtx, tikka(categoryId, { name: "Other" }));
    await expectApp(
      updateItem(A.ownerCtx, item.id, {
        variants: [{ id: other.variants[0]!.id, name: "Hijacked", pricePaise: 1 }],
      }),
      "not_found",
    );
  });

  it("publishes only with every size priced, and records who did it", async () => {
    const item = await createItem(
      A.ownerCtx,
      tikka(categoryId, { name: "Unpriced", variants: [{ name: "Regular", pricePaise: 0 }] }),
    );
    await expectField(setItemStatus(A.ownerCtx, item.id, "published"), "variants", /price/i);
    const priced = await updateItem(A.ownerCtx, item.id, {
      variants: [{ id: item.variants[0]!.id, name: "Regular", pricePaise: 25000 }],
    });
    expect(priced.status).toBe("draft");
    const published = await setItemStatus(A.ownerCtx, item.id, "published");
    expect(published.status).toBe("published");

    const audit = await forTenant(A.ownerCtx, (tx) => listAuditLogs(tx, { limit: 50 }));
    expect(audit.items.some((r) => r.action === "menu.published" && r.entityId === item.id)).toBe(
      true,
    );

    // A price change on a published dish is audited and shows in the history.
    await updateItem(A.ownerCtx, item.id, {
      variants: [{ id: item.variants[0]!.id, name: "Regular", pricePaise: 27500 }],
    });
    const audit2 = await forTenant(A.ownerCtx, (tx) => listAuditLogs(tx, { limit: 50 }));
    expect(
      audit2.items.some((r) => r.action === "menu.price_changed" && r.entityId === item.id),
    ).toBe(true);
    // The menu history is part of the audit log: action `menu.<verb>`, entity type `menu_item`.
    const history = await forTenant(A.ownerCtx, (tx) =>
      tx.select().from(auditLogs).where(and(eq(auditLogs.entityId, item.id), eq(auditLogs.entityType, "menu_item"))),
    );
    expect(history.map((h) => h.action)).toEqual(
      expect.arrayContaining(["menu.created", "menu.updated", "menu.published"]),
    );
    expect(history.every((h) => h.actorId === A.owner.id)).toBe(true);

    // Publishing cannot be undone by blanking a price.
    await expectField(
      updateItem(A.ownerCtx, item.id, {
        variants: [{ id: item.variants[0]!.id, name: "Regular", pricePaise: 0 }],
      }),
      "variants",
      /price/i,
    );
    const unpublished = await setItemStatus(A.ownerCtx, item.id, "draft");
    expect(unpublished.status).toBe("draft");
  });

  it("duplicates, moves, reorders and deletes", async () => {
    const dest = await createCategory(A.ownerCtx, { name: "Moved to" });
    const item = await createItem(A.ownerCtx, tikka(categoryId, { name: "Original" }));
    const copy = await duplicateItem(A.ownerCtx, item.id);
    expect(copy).toMatchObject({ name: "Original (copy)", status: "draft", categoryId });
    expect(copy.variants.map((v) => v.pricePaise)).toEqual([18000, 32000]);
    expect(copy.id).not.toBe(item.id);

    expect(await moveItems(A.ownerCtx, [item.id, copy.id], dest.id)).toBe(2);
    await reorderItems(A.ownerCtx, dest.id, [copy.id, item.id]);
    const menu = await getBuilderMenu(A.ownerCtx);
    expect(menu.items.filter((i) => i.categoryId === dest.id).map((i) => i.name)).toEqual([
      "Original (copy)",
      "Original",
    ]);
    await expectApp(reorderItems(A.ownerCtx, dest.id, [copy.id]), "conflict");

    await deleteItem(A.ownerCtx, copy.id);
    await expectApp(deleteItem(A.ownerCtx, copy.id), "not_found");
    const rows = await forTenant(A.ownerCtx, (tx) =>
      tx.select().from(itemVariants).where(eq(itemVariants.itemId, copy.id)),
    );
    expect(rows).toHaveLength(0);
  });
});

describe("extras groups (Tech_3.1.1, UX_3.2.1)", () => {
  let itemId: string;
  beforeAll(async () => {
    const cat = await createCategory(A.ownerCtx, { name: "With extras" });
    itemId = (await createItem(A.ownerCtx, tikka(cat.id, { name: "Dal" }))).id;
  });

  it("creates a group, attaches it, updates its choices and orders groups on a dish", async () => {
    const dips = await createGroup(A.ownerCtx, {
      name: "Dips",
      minSelect: 0,
      maxSelect: 2,
      modifiers: [
        { name: "Mint", priceDeltaPaise: 1000 },
        { name: "Garlic", priceDeltaPaise: 2000 },
      ],
    });
    const spice = await createGroup(A.ownerCtx, {
      name: "Spice",
      minSelect: 1,
      maxSelect: 1,
      modifiers: [{ name: "Mild" }, { name: "Hot" }],
    });
    expect(dips.modifiers.map((m) => [m.name, m.priceDeltaPaise])).toEqual([
      ["Mint", 1000],
      ["Garlic", 2000],
    ]);
    await attachGroup(A.ownerCtx, itemId, dips.id);
    await attachGroup(A.ownerCtx, itemId, spice.id);
    await attachGroup(A.ownerCtx, itemId, spice.id); // attaching twice is harmless
    let item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === itemId)!;
    expect(item.groupIds).toEqual([dips.id, spice.id]);

    await reorderItemGroups(A.ownerCtx, itemId, [spice.id, dips.id]);
    item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === itemId)!;
    expect(item.groupIds).toEqual([spice.id, dips.id]);

    const changed = await updateGroup(A.ownerCtx, dips.id, {
      name: "Dips and sauces",
      minSelect: 0,
      maxSelect: null,
      modifiers: [
        { id: dips.modifiers[0]!.id, name: "Mint chutney", priceDeltaPaise: 1500 },
        { name: "Tamarind", priceDeltaPaise: 0 },
      ],
    });
    expect(changed.modifiers.map((m) => m.name)).toEqual(["Mint chutney", "Tamarind"]);
    expect(changed.modifiers[0]?.id).toBe(dips.modifiers[0]!.id);
    expect(changed.itemCount).toBe(1);

    await detachGroup(A.ownerCtx, itemId, spice.id);
    item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === itemId)!;
    expect(item.groupIds).toEqual([dips.id]);

    await deleteGroup(A.ownerCtx, dips.id);
    item = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === itemId)!;
    expect(item.groupIds).toEqual([]);
  });

  it("rejects limits that cannot be met", async () => {
    await expectField(
      createGroup(A.ownerCtx, {
        name: "Bad",
        minSelect: 3,
        maxSelect: 2,
        modifiers: [{ name: "a" }, { name: "b" }, { name: "c" }],
      }),
      "maxSelect",
      /less than/i,
    );
    await expectField(
      createGroup(A.ownerCtx, {
        name: "Greedy",
        minSelect: 2,
        maxSelect: null,
        modifiers: [{ name: "only" }],
      }),
      "minSelect",
      /more than you offer/i,
    );
    await expectField(
      createGroup(A.ownerCtx, { name: "Empty", minSelect: 0, maxSelect: null, modifiers: [] }),
      "modifiers",
      /choice/i,
    );
    await expectField(
      createGroup(A.ownerCtx, {
        name: "Negative",
        minSelect: 0,
        maxSelect: null,
        modifiers: [{ name: "x", priceDeltaPaise: -5 }],
      }),
      "modifiers.0.priceDeltaPaise",
      /negative/i,
    );
  });
});

describe("permissions and publishing", () => {
  it("lets only people who may change the menu everywhere change the catalogue", async () => {
    // A cashier can see nothing of the menu builder.
    await expectApp(getBuilderMenu(cashier), "forbidden");
    await expectApp(createCategory(cashier, { name: "Nope" }), "forbidden");
    // A manager for one outlet may view the menu, but the catalogue is shared by every outlet.
    expect((await getBuilderMenu(manager)).categories.length).toBeGreaterThan(0);
    await expectApp(createCategory(manager, { name: "Nope" }), "forbidden");
    await expectApp(deleteItem(manager, "00000000-0000-7000-8000-000000000001"), "forbidden");
    await expectApp(
      setCategoryStatus(manager, "00000000-0000-7000-8000-000000000001", "published"),
      "forbidden",
    );
  });

  it("publishes and hides a category with an audit entry", async () => {
    const cat = await createCategory(A.ownerCtx, { name: "Seasonal" });
    // New categories start published; hiding and publishing again are both audited.
    expect(cat.status).toBe("published");
    expect((await setCategoryStatus(A.ownerCtx, cat.id, "draft")).status).toBe("draft");
    expect((await setCategoryStatus(A.ownerCtx, cat.id, "published")).status).toBe("published");
    const audit = await forTenant(A.ownerCtx, (tx) => listAuditLogs(tx, { limit: 50 }));
    const actions = audit.items.filter((r) => r.entityId === cat.id).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(["menu.published", "menu.unpublished"]));
  });
});

describe("tenant isolation of the catalogue", () => {
  it("never shows or touches another restaurant's menu", async () => {
    const cat = await createCategory(B.ownerCtx, { name: "B only" });
    const item = await createItem(B.ownerCtx, tikka(cat.id, { name: "B dish" }));
    const aMenu = await getBuilderMenu(A.ownerCtx);
    expect(aMenu.items.some((i) => i.id === item.id)).toBe(false);
    expect(aMenu.categories.some((c) => c.id === cat.id)).toBe(false);
    await expectApp(updateItem(A.ownerCtx, item.id, { name: "taken" }), "not_found");
    await expectApp(deleteItem(A.ownerCtx, item.id), "not_found");
    await expectApp(setItemStatus(A.ownerCtx, item.id, "published"), "not_found");
    await expectApp(
      createItem(A.ownerCtx, tikka(cat.id, { name: "into B's category" })),
      "validation_failed",
    );
    // Tax rates and counters are per restaurant too.
    await createStation(B.ownerCtx, B.branchId, { name: "B grill", key: "bgrill" });
    await expectField(
      createItem(
        A.ownerCtx,
        tikka((await createCategory(A.ownerCtx, { name: "X" })).id, { stationKey: "bgrill" }),
      ),
      "stationKey",
      /counter/i,
    );
  });
});
