import { beforeAll, describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setFeatured,
  setItemHidden,
  setItemStatus,
  setSoldOut,
  type ItemView,
} from "@/modules/menu";
import { saveHours } from "@/modules/outlets";
import { loadPublicRestaurant, loadTableMenu } from "@/modules/publicsite";
import {
  savePublicPageSettings,
  setHandle,
  setOutletHandle,
  getPublicPageSettings,
} from "@/modules/publicpage";
import { createTable, resolveQrToken, getTableQr } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { randomBytes } from "node:crypto";

const harness = withTestDatabase();
let A: Tenant;
let B: Tenant;
let handleA: string;
let handleB: string;
let tikka: ItemView;
let draft: ItemView;

const suffix = () => randomBytes(3).toString("hex");

beforeAll(async () => {
  harness.db();
  A = await makeTenant("pub-a");
  B = await makeTenant("pub-b");
  handleA = `pub-a-${suffix()}`;
  handleB = `pub-b-${suffix()}`;
  await setHandle(A.ownerCtx, handleA);
  await setHandle(B.ownerCtx, handleB);
  await setOutletHandle(A.ownerCtx, A.branchId, `mg-road-${suffix()}`);
  await setOutletHandle(A.ownerCtx, A.secondBranchId, `indiranagar-${suffix()}`);
  const cat = await createCategory(A.ownerCtx, { name: "Starters" });
  await setCategoryStatus(A.ownerCtx, cat.id, "published");
  tikka = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "No tax",
    variants: [{ name: "Regular", pricePaise: 25000 }],
  });
  draft = await createItem(A.ownerCtx, {
    categoryId: cat.id,
    name: "Secret Special",
    dietaryMark: "non_veg",
    taxRateName: "No tax",
    variants: [{ name: "Regular", pricePaise: 99000 }],
  });
  await setItemStatus(A.ownerCtx, tikka.id, "published");
  await setFeatured(A.ownerCtx, null, [tikka.id, draft.id]);
  const page = await getPublicPageSettings(A.ownerCtx);
  await savePublicPageSettings(A.ownerCtx, {
    ...page,
    accentCustom: undefined,
    published: false,
    tagline: "Smoky and fresh",
  });
}, 240_000);

const publish = async (value: boolean) => {
  const page = await getPublicPageSettings(A.ownerCtx);
  await savePublicPageSettings(A.ownerCtx, { ...page, accentCustom: undefined, published: value });
};

describe("a restaurant's public page (Tech_4.3.1, Tech_4.3.5)", () => {
  it("is not found while the page is off, exactly like an address that never existed", async () => {
    expect(await loadPublicRestaurant(handleA)).toEqual({ kind: "not_found" });
    expect(await loadPublicRestaurant("no-such-restaurant")).toEqual({ kind: "not_found" });
    expect(await loadPublicRestaurant("NOT VALID!")).toEqual({ kind: "not_found" });
  });

  it("shows the published page, in any letter case", async () => {
    await publish(true);
    const lower = await loadPublicRestaurant(handleA);
    const upper = await loadPublicRestaurant(handleA.toUpperCase());
    expect(lower.kind).toBe("ok");
    expect(upper.kind).toBe("ok");
    if (lower.kind !== "ok") throw new Error("unreachable");
    expect(lower.data.brand).toMatchObject({
      name: "Restaurant pub-a",
      handle: handleA,
      page: { tagline: "Smoky and fresh" },
    });
    // Two outlets: the brand page lists them and carries no menu of its own.
    expect(lower.data.outlets).toHaveLength(2);
    expect(lower.data.outlet).toBeNull();
    expect(lower.data.menu).toBeNull();
  });

  it("shows an outlet's own menu with only what guests may see", async () => {
    const outlets = (
      (await loadPublicRestaurant(handleA)) as {
        kind: "ok";
        data: { outlets: { id: string; handle: string | null }[] };
      }
    ).data.outlets;
    const first = outlets.find((o) => o.id === A.branchId)!;
    expect(first.handle).toBeTruthy();
    const page = await loadPublicRestaurant(handleA, first.handle);
    if (page.kind !== "ok") throw new Error("expected the outlet page");
    expect(page.data.outlet?.id).toBe(A.branchId);
    const names = page.data.menu!.items.map((i) => i.name);
    expect(names).toEqual(["Paneer Tikka"]);
    expect(JSON.stringify(page.data)).not.toContain("Secret Special");
    expect(JSON.stringify(page.data)).not.toContain("99000");
    // The draft is featured, but never reaches a guest.
    expect(page.data.menu!.featuredIds).toEqual([tikka.id]);
  });

  it("keeps sold-out dishes on the page, marked, and drops dishes hidden at the outlet", async () => {
    const outlets = (
      (await loadPublicRestaurant(handleA)) as {
        kind: "ok";
        data: { outlets: { id: string; handle: string | null }[] };
      }
    ).data.outlets;
    const first = outlets.find((o) => o.id === A.branchId)!;
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: tikka.id }, true);
    let page = await loadPublicRestaurant(handleA, first.handle);
    if (page.kind !== "ok") throw new Error("expected ok");
    expect(page.data.menu!.items[0]).toMatchObject({ name: "Paneer Tikka", soldOut: true });
    await setSoldOut(A.ownerCtx, A.branchId, { itemId: tikka.id }, false);
    await setItemHidden(A.ownerCtx, A.branchId, tikka.id, { hidden: true });
    page = await loadPublicRestaurant(handleA, first.handle);
    if (page.kind !== "ok") throw new Error("expected ok");
    expect(page.data.menu!.items).toHaveLength(0);
    await setItemHidden(A.ownerCtx, A.branchId, tikka.id, { hidden: null });
  });

  it("says open or closed from the real hours", async () => {
    const outlets = (
      (await loadPublicRestaurant(handleA)) as {
        kind: "ok";
        data: { outlets: { id: string; handle: string | null }[] };
      }
    ).data.outlets;
    const first = outlets.find((o) => o.id === A.branchId)!;
    await saveHours(
      A.ownerCtx,
      A.branchId,
      [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt: "11:00", closesAt: "23:00" })),
    );
    const noon = new Date("2026-10-22T06:30:00Z"); // 12:00 in Kolkata
    const night = new Date("2026-10-22T20:00:00Z"); // 01:30 the next morning
    const open = await loadPublicRestaurant(handleA, first.handle, noon);
    const closed = await loadPublicRestaurant(handleA, first.handle, night);
    if (open.kind !== "ok" || closed.kind !== "ok") throw new Error("expected ok");
    expect(open.data.outlet).toMatchObject({ open: true, openDetail: "Closes 11:00 pm" });
    expect(closed.data.outlet).toMatchObject({
      open: false,
      openDetail: "Opens today at 11:00 am",
    });
    expect(open.data.outlet?.weekHours).toEqual([
      { days: "Mon to Sun", times: "11:00 am to 11:00 pm" },
    ]);
    await saveHours(A.ownerCtx, A.branchId, []);
  });

  it("redirects a retired handle and never leaks across restaurants", async () => {
    const newHandle = `renamed-${suffix()}`;
    await setHandle(A.ownerCtx, newHandle);
    expect(await loadPublicRestaurant(handleA)).toEqual({ kind: "redirect", handle: newHandle });
    expect((await loadPublicRestaurant(newHandle)).kind).toBe("ok");
    // Restaurant B has not published: its page is not found, and A's outlet addresses mean nothing under B.
    expect(await loadPublicRestaurant(handleB)).toEqual({ kind: "not_found" });
    const outlets = (
      (await loadPublicRestaurant(newHandle)) as {
        kind: "ok";
        data: { outlets: { handle: string | null }[] };
      }
    ).data.outlets;
    expect((await loadPublicRestaurant(handleB, outlets[0]!.handle)).kind).toBe("not_found");
    await setHandle(A.ownerCtx, handleA);
  });

  it("answers not found for an outlet address that names nothing", async () => {
    expect(await loadPublicRestaurant(handleA, "no-such-outlet")).toEqual({ kind: "not_found" });
    expect(await loadPublicRestaurant(handleA, "Bad Outlet!")).toEqual({ kind: "not_found" });
  });
});

describe("the table menu (Tech_4.4.3)", () => {
  it("carries the table, the menu and whether ordering is open", async () => {
    const table = await createTable(A.ownerCtx, A.branchId, { label: "Table 7", seats: 4 });
    const qr = await getTableQr(A.ownerCtx, table.id);
    const scanned = await resolveQrToken(qr.url.split("/t/")[1] as string);
    expect(scanned).not.toBeNull();
    const menu = await loadTableMenu(scanned!, new Date("2026-10-22T06:30:00Z"));
    expect(menu).toMatchObject({
      table: { label: "Table 7" },
      ordering: { open: true, reason: null },
    });
    expect(menu!.menu.items.map((i) => i.name)).toEqual(["Paneer Tikka"]);
    expect(menu!.brand.handle).toBe(handleA);
    expect(JSON.stringify(menu)).not.toContain("Secret Special");

    await saveHours(
      A.ownerCtx,
      A.branchId,
      [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensAt: "03:00", closesAt: "03:01" })),
    );
    const closed = await loadTableMenu(scanned!, new Date("2026-10-22T06:30:00Z"));
    expect(closed?.ordering).toEqual({ open: false, reason: "closed" });
    await saveHours(A.ownerCtx, A.branchId, []);
  });

  it("shows the table menu even when the public page is off (the QR is the way in)", async () => {
    await publish(false);
    const table = await createTable(A.ownerCtx, A.branchId, { label: "Table 8", seats: 2 });
    const qr = await getTableQr(A.ownerCtx, table.id);
    const scanned = await resolveQrToken(qr.url.split("/t/")[1] as string);
    expect(await loadTableMenu(scanned!)).not.toBeNull();
    await publish(true);
  });
});
