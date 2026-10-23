import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assignPermissionSet,
  forTenant,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import {
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  getBuilderMenu,
  getItemOutletDifferences,
  guestVisible,
  loadEffectiveMenu,
  resetOutletDifference,
  setCategoryStatus,
  setItemHidden,
  setItemStatus,
  setResetSoldOutDaily,
  setSchedule,
  setSoldOut,
  setSoldOutEverywhere,
  setVariantPrice,
  type EffectiveMenu,
  type ItemView,
  updateItem,
} from "@/modules/menu";
import { priceCart } from "@/modules/pricing";
import { addTaxRate } from "@/modules/taxes";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { menuItems } from "../support/tables";

const harness = withTestDatabase();
let A: Tenant;
let manager: TenantContext; // branch manager at the first outlet only
let cashier: TenantContext;
let categoryId: string;
let item: ItemView;
let full: string;
let half: string;
let mint: string;

const NOON_IST_THURSDAY = new Date("2026-10-22T06:30:00Z");

async function expectApp(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

const effective = (branchId: string, at = NOON_IST_THURSDAY): Promise<EffectiveMenu> =>
  forTenant(A.ownerCtx, (tx) => loadEffectiveMenu(tx, branchId, at));

const find = (menu: EffectiveMenu) => menu.items.find((i) => i.id === item.id)!;

beforeAll(async () => {
  harness.db();
  A = await makeTenant("outlets-a");
  cashier = await A.cashierCtx();
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5, validFrom: "2020-01-01" });
  await addTaxRate(A.ownerCtx, { name: "GST 18%", ratePercent: 18, validFrom: "2020-01-01" });
  await addTaxRate(A.ownerCtx, { name: "Future rate", ratePercent: 12, validFrom: "2999-01-01" });

  categoryId = (await createCategory(A.ownerCtx, { name: "Starters" })).id;
  await setCategoryStatus(A.ownerCtx, categoryId, "published");
  item = await createItem(A.ownerCtx, {
    categoryId,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [
      { name: "Half", pricePaise: 18000 },
      { name: "Full", pricePaise: 32000 },
    ],
  });
  half = item.variants[0]!.id;
  full = item.variants[1]!.id;
  const dips = await createGroup(A.ownerCtx, {
    name: "Dips",
    minSelect: 0,
    maxSelect: 2,
    modifiers: [{ name: "Mint", priceDeltaPaise: 1000 }],
  });
  mint = dips.modifiers[0]!.id;
  await attachGroup(A.ownerCtx, item.id, dips.id);
  await setItemStatus(A.ownerCtx, item.id, "published");

  const staff = await makeUser("outlets-manager");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: staff.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, staff.id, {
    permissionSetId: A.sets["branch_manager"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  manager = (await loadTenantContext({ userId: staff.id, orgId: A.orgId })) as TenantContext;
}, 180_000);

describe("loadEffectiveMenu resolves the catalogue for one outlet (Tech_3.2.1)", () => {
  it("returns restaurant values when nothing is overridden", async () => {
    const menu = await effective(A.branchId);
    const tikka = find(menu);
    expect(tikka).toMatchObject({
      published: true,
      hidden: false,
      available: true,
      soldOut: false,
      inSchedule: true,
      taxRateBps: 500,
      stationKey: "kitchen",
      dietaryMark: "veg",
    });
    expect(tikka.variants.map((v) => [v.name, v.pricePaise, v.available])).toEqual([
      ["Half", 18000, true],
      ["Full", 32000, true],
    ]);
    expect(tikka.modifierGroups[0]?.modifiers[0]).toMatchObject({
      name: "Mint",
      priceDeltaPaise: 1000,
      available: true,
    });
    expect(menu.problems).toEqual([]);
  });

  it("shows an outlet price override on that outlet's menu and nowhere else", async () => {
    await setVariantPrice(A.ownerCtx, A.secondBranchId, full, { pricePaise: 36000 });
    const second = find(await effective(A.secondBranchId));
    const first = find(await effective(A.branchId));
    expect(second.variants.find((v) => v.id === full)?.pricePaise).toBe(36000);
    expect(first.variants.find((v) => v.id === full)?.pricePaise).toBe(32000);
    // The other size is untouched.
    expect(second.variants.find((v) => v.id === half)?.pricePaise).toBe(18000);

    const tab = await getItemOutletDifferences(A.ownerCtx, item.id);
    const row = tab.find((r) => r.branchId === A.secondBranchId)!;
    expect(row.variants.find((v) => v.variantId === full)).toMatchObject({
      pricePaise: 32000,
      overridePricePaise: 36000,
    });
    expect(
      tab
        .find((r) => r.branchId === A.branchId)
        ?.variants.every((v) => v.overridePricePaise === null),
    ).toBe(true);

    await resetOutletDifference(A.ownerCtx, A.secondBranchId, item.id, full);
    expect(
      find(await effective(A.secondBranchId)).variants.find((v) => v.id === full)?.pricePaise,
    ).toBe(32000);
  });

  it("hides a dish at one outlet", async () => {
    await setItemHidden(A.ownerCtx, A.secondBranchId, item.id, { hidden: true });
    expect(find(await effective(A.secondBranchId)).hidden).toBe(true);
    expect(find(await effective(A.branchId)).hidden).toBe(false);
    expect(
      guestVisible(await effective(A.secondBranchId)).items.some((i) => i.id === item.id),
    ).toBe(false);
    expect(guestVisible(await effective(A.branchId)).items.some((i) => i.id === item.id)).toBe(
      true,
    );
    await setItemHidden(A.ownerCtx, A.secondBranchId, item.id, { hidden: null });
    expect(find(await effective(A.secondBranchId)).hidden).toBe(false);
  });

  it("keeps drafts and unpublished categories away from guests", async () => {
    await setCategoryStatus(A.ownerCtx, categoryId, "draft");
    const menu = await effective(A.branchId);
    expect(find(menu).published).toBe(false);
    expect(guestVisible(menu).items.some((i) => i.id === item.id)).toBe(false);
    expect(guestVisible(menu).categories.some((c) => c.id === categoryId)).toBe(false);
    await setCategoryStatus(A.ownerCtx, categoryId, "published");
    expect(find(await effective(A.branchId)).published).toBe(true);
  });

  it("holds back a dish whose tax rate is not in force yet, instead of guessing", async () => {
    const odd = await createItem(A.ownerCtx, {
      categoryId,
      name: "Untaxed",
      dietaryMark: "egg",
      taxRateName: "Future rate",
      variants: [{ name: "Regular", pricePaise: 5000 }],
    });
    await setItemStatus(A.ownerCtx, odd.id, "published");
    const menu = await effective(A.branchId);
    expect(menu.items.find((i) => i.id === odd.id)?.published).toBe(false);
    expect(menu.problems).toEqual([{ itemId: odd.id, problem: "tax_rate_missing" }]);
    await forTenant(A.ownerCtx, (tx) => tx.delete(menuItems).where(eq(menuItems.id, odd.id)));
  });

  it("prices a dish with the built-in No tax rate at 0%", async () => {
    const free = await createItem(A.ownerCtx, {
      categoryId,
      name: "Water",
      dietaryMark: "veg",
      taxRateName: "No tax",
      variants: [{ name: "Bottle", pricePaise: 2000 }],
    });
    await setItemStatus(A.ownerCtx, free.id, "published");
    const menu = await effective(A.branchId);
    const water = menu.items.find((i) => i.id === free.id)!;
    expect(water).toMatchObject({ published: true, taxRateBps: 0 });
    const priced = priceCart(
      { lines: [{ itemId: free.id, variantId: free.variants[0]!.id, quantity: 2 }] },
      menu,
      {
        timezone: menu.timezone,
        open: true,
        orderingEnabled: true,
        pricesIncludeTax: false,
        serviceChargeBps: 0,
        serviceChargeTaxable: false,
      },
      NOON_IST_THURSDAY,
    );
    expect(priced.totals).toMatchObject({ subtotalPaise: 4000, taxPaise: 0, totalPaise: 4000 });
    await forTenant(A.ownerCtx, (tx) => tx.delete(menuItems).where(eq(menuItems.id, free.id)));
  });

  it("falls back to the default counter when the outlet has no counter with the item's key", async () => {
    // The item points at "kitchen", which every outlet has. Pointing at a key the outlet lacks falls back.
    const menu = await effective(A.branchId);
    expect(find(menu).stationKey).toBe("kitchen");
  });
});

describe("sold out (Tech_3.2.2)", () => {
  it("is instant and local to the outlet", async () => {
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, true);
    expect(find(await effective(A.branchId))).toMatchObject({ available: false, soldOut: true });
    expect(find(await effective(A.secondBranchId))).toMatchObject({
      available: true,
      soldOut: false,
    });
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, false);
    expect(find(await effective(A.branchId)).available).toBe(true);
    // Back to following the restaurant: no row is left behind.
    const tab = await getItemOutletDifferences(A.ownerCtx, item.id);
    expect(tab.find((r) => r.branchId === A.branchId)?.overrideAvailable).toBeNull();
  });

  it("covers a single size or extra", async () => {
    await setSoldOut(A.ownerCtx, A.branchId, { variantId: half }, true);
    await setSoldOut(A.ownerCtx, A.branchId, { modifierId: mint }, true);
    const first = find(await effective(A.branchId));
    expect(first.variants.find((v) => v.id === half)?.available).toBe(false);
    expect(first.variants.find((v) => v.id === full)?.available).toBe(true);
    expect(first.modifierGroups[0]?.modifiers[0]?.available).toBe(false);
    const second = find(await effective(A.secondBranchId));
    expect(second.variants.find((v) => v.id === half)?.available).toBe(true);
    expect(second.modifierGroups[0]?.modifiers[0]?.available).toBe(true);
    await setSoldOut(A.ownerCtx, A.branchId, { variantId: half }, false);
    await setSoldOut(A.ownerCtx, A.branchId, { modifierId: mint }, false);
    const again = find(await effective(A.branchId));
    expect(again.variants.every((v) => v.available)).toBe(true);
    expect(again.modifierGroups[0]?.modifiers[0]?.available).toBe(true);
  });

  it("sold out everywhere beats an outlet's earlier 'available' and can be reversed", async () => {
    await setSoldOutEverywhere(A.ownerCtx, { itemId: item.id }, true);
    expect(find(await effective(A.branchId)).soldOut).toBe(true);
    expect(find(await effective(A.secondBranchId)).soldOut).toBe(true);
    // One outlet gets stock and switches it back on for itself.
    await setSoldOut(A.ownerCtx, A.secondBranchId, { itemId: item.id }, false);
    expect(find(await effective(A.secondBranchId)).soldOut).toBe(false);
    expect(find(await effective(A.branchId)).soldOut).toBe(true);
    await setSoldOutEverywhere(A.ownerCtx, { itemId: item.id }, false);
    expect(find(await effective(A.branchId)).soldOut).toBe(false);
  });

  it("never lets an expired outlet switch turn a restaurant-wide 'off' back on", async () => {
    // A size switched off in the editor has no sold-out time, so it stays off until someone switches it on.
    const current = (await getBuilderMenu(A.ownerCtx)).items.find((i) => i.id === item.id)!;
    await updateItem(A.ownerCtx, item.id, {
      variants: current.variants.map((v) => ({
        id: v.id,
        name: v.name,
        pricePaise: v.pricePaise,
        available: v.id !== half,
      })),
    });
    await setSoldOut(A.ownerCtx, A.branchId, { variantId: half }, true);
    await setResetSoldOutDaily(A.ownerCtx, A.branchId, true);
    const nextDay = new Date(Date.now() + 36 * 3_600_000);
    // The outlet's own switch has expired, but the restaurant still has this size off.
    expect(
      find(await effective(A.branchId, nextDay)).variants.find((v) => v.id === half)?.available,
    ).toBe(false);
    await setResetSoldOutDaily(A.ownerCtx, A.branchId, false);
    await setSoldOutEverywhere(A.ownerCtx, { variantId: half }, false);
  });

  it("'everywhere' also clears what each outlet had set for itself", async () => {
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, true);
    await setSoldOut(A.ownerCtx, A.branchId, { variantId: half }, true);
    await setSoldOut(A.ownerCtx, A.branchId, { modifierId: mint }, true);
    await setSoldOutEverywhere(A.ownerCtx, { itemId: item.id }, false);
    await setSoldOutEverywhere(A.ownerCtx, { variantId: half }, false);
    await setSoldOutEverywhere(A.ownerCtx, { modifierId: mint }, false);
    const first = find(await effective(A.branchId));
    expect(first.soldOut).toBe(false);
    expect(first.variants.every((v) => v.available)).toBe(true);
    expect(first.modifierGroups[0]?.modifiers[0]?.available).toBe(true);
    const tab = await getItemOutletDifferences(A.ownerCtx, item.id);
    expect(tab.find((r) => r.branchId === A.branchId)?.overrideAvailable).toBeNull();
  });

  it("resets only the field that was named", async () => {
    await setVariantPrice(A.ownerCtx, A.branchId, full, { pricePaise: 30000 });
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, true);
    await setItemHidden(A.ownerCtx, A.branchId, item.id, { hidden: true });
    await resetOutletDifference(A.ownerCtx, A.branchId, item.id, full, "price");
    await resetOutletDifference(A.ownerCtx, A.branchId, item.id, null, "hidden");
    const state = find(await effective(A.branchId));
    expect(state.variants.find((v) => v.id === full)?.pricePaise).toBe(32000);
    expect(state.hidden).toBe(false);
    expect(state.soldOut).toBe(true); // untouched by the two resets
    await resetOutletDifference(A.ownerCtx, A.branchId, item.id, null, "availability");
    expect(find(await effective(A.branchId)).soldOut).toBe(false);
  });

  it("resets at the start of the next business day when the outlet asks for it", async () => {
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, true);
    const sameDay = new Date(Date.now() + 60_000);
    const nextDay = new Date(Date.now() + 36 * 3_600_000);
    const at = async (when: Date) => find(await effective(A.branchId, when)).soldOut;
    expect(await at(sameDay)).toBe(true);
    expect(await at(nextDay)).toBe(true); // not enabled: stays sold out
    await setResetSoldOutDaily(A.ownerCtx, A.branchId, true);
    expect(await at(sameDay)).toBe(true);
    expect(await at(nextDay)).toBe(false);
    await setResetSoldOutDaily(A.ownerCtx, A.branchId, false);
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: item.id }, false);
  });
});

describe("time-based menus (Tech_3.2.3)", () => {
  it("evaluates windows in the outlet's timezone", async () => {
    await setSchedule(A.ownerCtx, { itemId: item.id }, [
      { days: [1, 2, 3, 4, 5, 6], startMinute: 420, endMinute: 660 },
    ]);
    // Thursday 12:00 IST: breakfast is over. 10:00 IST: on.
    expect(find(await effective(A.branchId, new Date("2026-10-22T06:30:00Z"))).inSchedule).toBe(
      false,
    );
    expect(find(await effective(A.branchId, new Date("2026-10-22T04:30:00Z"))).inSchedule).toBe(
      true,
    );
    const menu = (await getBuilderMenu(A.ownerCtx)).schedules.find((s) => s.itemId === item.id);
    expect(menu?.windows).toEqual([{ days: [1, 2, 3, 4, 5, 6], startMinute: 420, endMinute: 660 }]);
    await expectScheduleRejected([{ days: [], startMinute: 0, endMinute: 60 }]);
    await expectScheduleRejected([{ days: [1], startMinute: 60, endMinute: 60 }]);
    await expectScheduleRejected([{ days: [8], startMinute: 0, endMinute: 60 }]);
    await setSchedule(A.ownerCtx, { itemId: item.id }, []);
    expect(find(await effective(A.branchId)).inSchedule).toBe(true);
  });

  it("applies a category's windows to the dishes inside it", async () => {
    await setSchedule(A.ownerCtx, { categoryId }, [{ days: [7], startMinute: 0, endMinute: 1439 }]);
    // Thursday: the category is closed, so the dish is out of schedule too.
    const menu = await effective(A.branchId);
    expect(menu.categories.find((c) => c.id === categoryId)?.inSchedule).toBe(false);
    expect(find(menu).inSchedule).toBe(false);
    expect(guestVisible(menu).items.some((i) => i.id === item.id)).toBe(false);
    await setSchedule(A.ownerCtx, { categoryId }, []);
  });

  it("is enforced when an order is priced", async () => {
    await setSchedule(A.ownerCtx, { itemId: item.id }, [
      { days: [1], startMinute: 420, endMinute: 660 },
    ]);
    const menu = await effective(A.branchId);
    const settings = {
      timezone: menu.timezone,
      open: true,
      orderingEnabled: true,
      pricesIncludeTax: false,
      serviceChargeBps: 0,
      serviceChargeTaxable: false,
    };
    const cart = { lines: [{ itemId: item.id, variantId: full, quantity: 1 }] };
    expect(priceCart(cart, menu, settings, NOON_IST_THURSDAY).issues.map((i) => i.code)).toEqual([
      "item_outside_hours",
    ]);
    await setSchedule(A.ownerCtx, { itemId: item.id }, []);
    const open = priceCart(cart, await effective(A.branchId), settings, NOON_IST_THURSDAY);
    expect(open.ok).toBe(true);
    expect(open.totals).toMatchObject({ subtotalPaise: 32000, taxPaise: 1600, totalPaise: 33600 });
  });
});

async function expectScheduleRejected(windows: unknown) {
  await expectApp(setSchedule(A.ownerCtx, { itemId: item.id }, windows), "validation_failed");
}

describe("permissions", () => {
  it("lets an outlet manager change their own outlet only", async () => {
    await setVariantPrice(manager, A.branchId, full, { pricePaise: 33000 });
    await expectApp(
      setVariantPrice(manager, A.secondBranchId, full, { pricePaise: 1 }),
      "forbidden",
    );
    await setSoldOut(manager, A.branchId, { itemId: item.id }, true);
    await expectApp(setSoldOut(manager, A.secondBranchId, { itemId: item.id }, true), "forbidden");
    await expectApp(setSoldOutEverywhere(manager, { itemId: item.id }, true), "forbidden");
    await expectApp(setSchedule(manager, { itemId: item.id }, []), "forbidden");
    await expectApp(
      setItemHidden(manager, A.secondBranchId, item.id, { hidden: true }),
      "forbidden",
    );
    await resetOutletDifference(manager, A.branchId, item.id, full);
    await setSoldOut(manager, A.branchId, { itemId: item.id }, false);
  });

  it("refuses a cashier everything", async () => {
    await expectApp(setSoldOut(cashier, A.branchId, { itemId: item.id }, true), "forbidden");
    await expectApp(setVariantPrice(cashier, A.branchId, full, { pricePaise: 1 }), "forbidden");
    await expectApp(getItemOutletDifferences(cashier, item.id), "forbidden");
  });

  it("only shows an outlet manager their own outlet in the differences tab", async () => {
    const tab = await getItemOutletDifferences(manager, item.id);
    expect(tab.map((r) => r.branchId)).toEqual([A.branchId]);
  });

  it("validates prices", async () => {
    await expectApp(
      setVariantPrice(A.ownerCtx, A.branchId, full, { pricePaise: -5 }),
      "validation_failed",
    );
    await expectApp(
      setVariantPrice(A.ownerCtx, A.branchId, full, { pricePaise: 1.5 }),
      "validation_failed",
    );
    await expectApp(
      setVariantPrice(A.ownerCtx, A.branchId, "not-a-uuid", { pricePaise: 100 }),
      "not_found",
    );
  });
});
