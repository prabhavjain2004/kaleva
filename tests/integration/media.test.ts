import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assignPermissionSet,
  forTenant,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import { createCategory, createItem, updateItem } from "@/modules/menu";
import { cleanupUnusedAssets, processImage, uploadImage } from "@/modules/media";
import { addTaxRate } from "@/modules/taxes";
import { createMembership } from "@/modules/tenancy";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { MemoryFileStore, overrideFileStore } from "@/lib/storage";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";
import { mediaAssets } from "../support/tables";

const harness = withTestDatabase();
const store = new MemoryFileStore();
let A: Tenant;
let B: Tenant;
let cashier: TenantContext;
let manager: TenantContext;
let categoryId: string;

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

const photo = (width = 400, height = 300, color = "#c0392b") =>
  sharp({ create: { width, height, channels: 3, background: color } });

beforeAll(async () => {
  harness.db();
  overrideFileStore(store);
  A = await makeTenant("media-a");
  B = await makeTenant("media-b");
  cashier = await A.cashierCtx();
  const staff = await makeUser("media-manager");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: staff.id, organizationId: A.orgId, kind: "staff" }),
  );
  await assignPermissionSet(A.ownerCtx, staff.id, {
    permissionSetId: A.sets["branch_manager"] as string,
    allBranches: false,
    branchIds: [A.branchId],
  });
  manager = (await loadTenantContext({ userId: staff.id, orgId: A.orgId })) as TenantContext;
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  categoryId = (await createCategory(A.ownerCtx, { name: "Pictures" })).id;
}, 180_000);

afterAll(() => overrideFileStore(undefined));

describe("processImage (Tech_3.3.1)", () => {
  it("strips metadata, including location, and writes WebP", async () => {
    const withExif = await photo()
      .jpeg()
      .withExif({ IFD0: { ImageDescription: "secret location", Copyright: "someone" } })
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const out = await processImage(withExif);
    const meta = await sharp(out.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(out.data.toString("latin1")).not.toContain("secret location");
    expect(out).toMatchObject({ width: 400, height: 300, contentType: "image/webp" });
  });

  it("turns a rotated phone photo upright", async () => {
    const rotated = await photo(400, 300).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const out = await processImage(rotated);
    expect([out.width, out.height]).toEqual([300, 400]);
  });

  it("shrinks big pictures and never enlarges small ones", async () => {
    const big = await processImage(await photo(3200, 2400).png().toBuffer());
    expect(Math.max(big.width, big.height)).toBe(1600);
    expect([big.width, big.height]).toEqual([1600, 1200]);
    const small = await processImage(await photo(100, 80).png().toBuffer());
    expect([small.width, small.height]).toEqual([100, 80]);
  });

  it("accepts PNG and WebP", async () => {
    await processImage(await photo().png().toBuffer());
    await processImage(await photo().webp().toBuffer());
  });

  it("rejects things that are not photos we can use", async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    );
    const gif = await photo(10, 10).gif().toBuffer();
    for (const bad of [
      Buffer.alloc(0),
      Buffer.from("hello"),
      svg,
      gif,
      Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]),
    ]) {
      await expectApp(processImage(bad), "validation_failed", /JPG, PNG or WebP|too large/);
    }
  });

  it("rejects files over the size limit and decompression bombs", async () => {
    await expectApp(
      processImage(Buffer.alloc(4 * 1024 * 1024 + 1)),
      "validation_failed",
      /too large/,
    );
    const huge = await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: "#fff" },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(huge.length).toBeLessThan(4 * 1024 * 1024);
    await expectApp(processImage(huge), "validation_failed");
  });
});

describe("uploadImage", () => {
  it("stores under the restaurant's own path and returns a public URL", async () => {
    const bytes = await photo(500, 400, "#2980b9").jpeg().toBuffer();
    const media = await uploadImage(A.ownerCtx, "menu", bytes);
    expect(media).toMatchObject({ width: 500, height: 400 });
    expect(media.url).toMatch(/^\/api\/media\/file\/org\/.+\.webp$/);
    const key = media.url.replace("/api/media/file/", "");
    expect(key.startsWith(`org/${A.orgId}/menu/`)).toBe(true);
    expect(store.files.has(key)).toBe(true);
    expect(store.files.get(key)?.contentType).toBe("image/webp");
  });

  it("returns the same picture for the same bytes, and keeps restaurants apart", async () => {
    const bytes = await photo(320, 240, "#27ae60").png().toBuffer();
    const first = await uploadImage(A.ownerCtx, "menu", bytes);
    const again = await uploadImage(A.ownerCtx, "menu", bytes);
    expect(again.id).toBe(first.id);
    const other = await uploadImage(B.ownerCtx, "menu", bytes);
    expect(other.id).not.toBe(first.id);
    expect(other.url).toContain(`org/${B.orgId}/`);
    expect(first.url).toContain(`org/${A.orgId}/`);
    // A's list never shows B's file.
    const rows = await forTenant(A.ownerCtx, (tx) => tx.select().from(mediaAssets));
    expect(rows.every((r) => r.organizationId === A.orgId)).toBe(true);
  });

  it("handles two identical uploads at the same moment", async () => {
    const bytes = await photo(210, 210, "#8e44ad").png().toBuffer();
    const [x, y] = await Promise.all([
      uploadImage(A.ownerCtx, "menu", bytes),
      uploadImage(A.ownerCtx, "menu", bytes),
    ]);
    expect(x.id).toBe(y.id);
  });

  it("checks permission for the purpose", async () => {
    const bytes = await photo(120, 120, "#d35400").jpeg().toBuffer();
    await expectApp(uploadImage(cashier, "menu", bytes), "forbidden");
    await expectApp(uploadImage(cashier, "brand", bytes), "forbidden");
    // The catalogue is shared by every outlet, so an outlet manager cannot add menu pictures.
    await expectApp(uploadImage(manager, "menu", bytes), "forbidden");
    await expectApp(uploadImage(A.ownerCtx, "evil" as never, bytes), "validation_failed");
    expect((await uploadImage(A.ownerCtx, "brand", bytes)).id).toBeTruthy();
  });
});

describe("pictures on dishes", () => {
  it("lets a dish use its own picture only", async () => {
    const mine = await uploadImage(
      A.ownerCtx,
      "menu",
      await photo(300, 300, "#16a085").png().toBuffer(),
    );
    const theirs = await uploadImage(
      B.ownerCtx,
      "menu",
      await photo(301, 301, "#f39c12").png().toBuffer(),
    );
    const item = await createItem(A.ownerCtx, {
      categoryId,
      name: "Picture dish",
      dietaryMark: "veg",
      taxRateName: "GST 5%",
      imageAssetId: mine.id,
      variants: [{ name: "Regular", pricePaise: 10000 }],
    });
    expect(item.imageAssetId).toBe(mine.id);
    await expectApp(
      updateItem(A.ownerCtx, item.id, { imageAssetId: theirs.id }),
      "validation_failed",
      /picture/,
    );
    await expectApp(
      updateItem(A.ownerCtx, item.id, { imageAssetId: "not-a-uuid" }),
      "validation_failed",
    );
    expect((await updateItem(A.ownerCtx, item.id, { imageAssetId: null })).imageAssetId).toBeNull();
  });
});

describe("cleanup of unused pictures (Tech_3.3.3)", () => {
  it("removes old unused pictures, keeps used and recent ones", async () => {
    const used = await uploadImage(
      A.ownerCtx,
      "menu",
      await photo(222, 111, "#34495e").png().toBuffer(),
    );
    const unused = await uploadImage(
      A.ownerCtx,
      "menu",
      await photo(223, 111, "#7f8c8d").png().toBuffer(),
    );
    const recent = await uploadImage(
      A.ownerCtx,
      "menu",
      await photo(224, 111, "#95a5a6").png().toBuffer(),
    );
    await createItem(A.ownerCtx, {
      categoryId,
      name: "Uses a picture",
      dietaryMark: "egg",
      taxRateName: "GST 5%",
      imageAssetId: used.id,
      variants: [{ name: "Regular", pricePaise: 5000 }],
    });
    const old = new Date(Date.now() - 10 * 24 * 3_600_000);
    await withScope({ system: true }, async (tx) => {
      await tx.update(mediaAssets).set({ createdAt: old }).where(eq(mediaAssets.id, used.id));
      await tx.update(mediaAssets).set({ createdAt: old }).where(eq(mediaAssets.id, unused.id));
    });
    const key = (url: string) => url.replace("/api/media/file/", "");
    const result = await cleanupUnusedAssets();
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    const left = await forTenant(A.ownerCtx, (tx) =>
      tx.select({ id: mediaAssets.id }).from(mediaAssets),
    );
    const ids = left.map((r) => r.id);
    expect(ids).toContain(used.id);
    expect(ids).toContain(recent.id);
    expect(ids).not.toContain(unused.id);
    expect(store.files.has(key(unused.url))).toBe(false);
    expect(store.files.has(key(used.url))).toBe(true);
    // Running again changes nothing.
    expect((await cleanupUnusedAssets()).deleted).toBe(0);
  });

  it("keeps a picture that was uploaded again just before cleanup runs", async () => {
    const bytes = await photo(260, 130, "#1abc9c").png().toBuffer();
    const first = await uploadImage(A.ownerCtx, "menu", bytes);
    const old = new Date(Date.now() - 10 * 24 * 3_600_000);
    await withScope({ system: true }, (tx) =>
      tx.update(mediaAssets).set({ createdAt: old }).where(eq(mediaAssets.id, first.id)),
    );
    // Someone picks the same photo again: it is theirs to use now, so cleanup must leave it alone.
    const again = await uploadImage(A.ownerCtx, "menu", bytes);
    expect(again.id).toBe(first.id);
    await cleanupUnusedAssets();
    const rows = await forTenant(A.ownerCtx, (tx) =>
      tx.select({ id: mediaAssets.id }).from(mediaAssets),
    );
    expect(rows.map((r) => r.id)).toContain(first.id);
    expect(store.files.has(first.url.replace("/api/media/file/", ""))).toBe(true);
  });
});
