import { beforeAll, describe, expect, it } from "vitest";
import { forTenant, type TenantContext } from "@/modules/access";
import {
  createCategory,
  createItem,
  getFeatured,
  getFeaturedForGuests,
  MAX_FEATURED,
  setCategoryStatus,
  setFeatured,
  setItemHidden,
  setItemStatus,
  setSchedule,
  type ItemView,
} from "@/modules/menu";
import { addTaxRate } from "@/modules/taxes";
import { AppError } from "@/lib/errors";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let cashier: TenantContext;
const dishes: ItemView[] = [];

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

const guestNames = (branchId: string, at?: Date) =>
  forTenant(A.ownerCtx, async (tx) =>
    (await getFeaturedForGuests(tx, branchId, at)).map((i) => i.name),
  );

beforeAll(async () => {
  harness.db();
  A = await makeTenant("featured-a");
  cashier = await A.cashierCtx();
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5, validFrom: "2020-01-01" });
  const cat = await createCategory(A.ownerCtx, { name: "Specials" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  for (let i = 1; i <= 10; i += 1) {
    const item = await createItem(A.ownerCtx, {
      categoryId: cat.id,
      name: `Dish ${i}`,
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      variants: [{ name: "Regular", pricePaise: 10000 + i }],
    });
    // The first nine are published; the tenth stays a draft.
    dishes.push(i <= 9 ? await setItemStatus(A.ownerCtx, item.id, "published") : item);
  }
}, 240_000);

describe("featured dishes (Tech_3.7)", () => {
  it("saves a short ordered list and reads it back", async () => {
    const list = await setFeatured(A.ownerCtx, null, [dishes[2]!.id, dishes[0]!.id, dishes[1]!.id]);
    expect(list.items.map((i) => i.name)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
    expect((await getFeatured(A.ownerCtx, null)).items.map((i) => i.name)).toEqual([
      "Dish 3",
      "Dish 1",
      "Dish 2",
    ]);
    // Replacing keeps only the new list.
    await setFeatured(A.ownerCtx, null, [dishes[1]!.id]);
    expect((await getFeatured(A.ownerCtx, null)).items).toHaveLength(1);
    await setFeatured(A.ownerCtx, null, [dishes[2]!.id, dishes[0]!.id, dishes[1]!.id]);
  });

  it("limits the list and rejects duplicates and dishes that are not on the menu", async () => {
    const nine = dishes.slice(0, 9).map((d) => d.id);
    expect(nine.length).toBeGreaterThan(MAX_FEATURED);
    await expectApp(setFeatured(A.ownerCtx, null, nine), "validation_failed", /up to 8/);
    await expectApp(
      setFeatured(A.ownerCtx, null, [dishes[0]!.id, dishes[0]!.id]),
      "validation_failed",
      /once/,
    );
    await expectApp(
      setFeatured(A.ownerCtx, null, ["00000000-0000-7000-8000-000000000001"]),
      "validation_failed",
      /not on your menu/,
    );
    await expectApp(setFeatured(A.ownerCtx, null, ["nope"]), "validation_failed");
    await expectApp(
      setFeatured(A.ownerCtx, "00000000-0000-7000-8000-000000000001", []),
      "not_found",
    );
    // A failed save leaves the old list in place.
    expect((await getFeatured(A.ownerCtx, null)).items).toHaveLength(3);
  });

  it("shows guests only dishes they can see, and drops others without anyone editing the list", async () => {
    expect(await guestNames(A.branchId)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
    await setItemStatus(A.ownerCtx, dishes[0]!.id, "draft");
    expect(await guestNames(A.branchId)).toEqual(["Dish 3", "Dish 2"]);
    await setItemStatus(A.ownerCtx, dishes[0]!.id, "published");
    expect(await guestNames(A.branchId)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
    // Hidden at one outlet only.
    await setItemHidden(A.ownerCtx, A.secondBranchId, dishes[1]!.id, { hidden: true });
    expect(await guestNames(A.secondBranchId)).toEqual(["Dish 3", "Dish 1"]);
    expect(await guestNames(A.branchId)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
    await setItemHidden(A.ownerCtx, A.secondBranchId, dishes[1]!.id, { hidden: null });
    // Outside its serving times.
    await setSchedule(A.ownerCtx, { itemId: dishes[2]!.id }, [
      { days: [7], startMinute: 0, endMinute: 60 },
    ]);
    expect(await guestNames(A.branchId, new Date("2026-10-22T06:30:00Z"))).toEqual([
      "Dish 1",
      "Dish 2",
    ]);
    await setSchedule(A.ownerCtx, { itemId: dishes[2]!.id }, []);
  });

  it("lets an outlet have its own list, and falls back to the restaurant's list", async () => {
    await setFeatured(A.ownerCtx, A.secondBranchId, [dishes[4]!.id, dishes[3]!.id]);
    expect(await guestNames(A.secondBranchId)).toEqual(["Dish 5", "Dish 4"]);
    expect(await guestNames(A.branchId)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
    await setFeatured(A.ownerCtx, A.secondBranchId, []);
    expect(await guestNames(A.secondBranchId)).toEqual(["Dish 3", "Dish 1", "Dish 2"]);
  });

  it("can feature a draft but never shows it", async () => {
    await setFeatured(A.ownerCtx, A.branchId, [dishes[9]!.id, dishes[0]!.id]);
    const list = await getFeatured(A.ownerCtx, A.branchId);
    expect(list.items.map((i) => [i.name, i.published])).toEqual([
      ["Dish 10", false],
      ["Dish 1", true],
    ]);
    expect(await guestNames(A.branchId)).toEqual(["Dish 1"]);
    await setFeatured(A.ownerCtx, A.branchId, []);
  });

  it("refuses people without access to the public page", async () => {
    await expectApp(setFeatured(cashier, null, []), "forbidden");
    await expectApp(getFeatured(cashier, null), "forbidden");
  });
});
