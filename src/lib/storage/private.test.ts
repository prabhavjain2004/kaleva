import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  LocalDiskPrivateStore,
  MemoryPrivateStore,
  assertValidPrivateKey,
  privateKey,
} from "./private";

const ORG = "00000000-0000-4000-8000-000000000001";
const FILE = "00000000-0000-4000-8000-0000000000aa";

describe("private file keys", () => {
  it("builds the key from the restaurant, the purpose and the content type", () => {
    expect(privateKey(ORG, "exports", FILE, "application/zip")).toBe(`org/${ORG}/exports/${FILE}.zip`);
    expect(privateKey(ORG, "exports", FILE, "text/csv")).toBe(`org/${ORG}/exports/${FILE}.csv`);
    expect(privateKey(ORG, "receipts", FILE, "image/webp")).toBe(`org/${ORG}/receipts/${FILE}.webp`);
    expect(privateKey(ORG, "exports", FILE, "text/plain")).toBe(`org/${ORG}/exports/${FILE}.bin`);
  });

  it("refuses keys that could leave the restaurant's folder or name another purpose", () => {
    for (const bad of [
      `org/${ORG}/exports/../../x.zip`,
      `org/${ORG}/menu/${FILE}.webp`,
      `../org/${ORG}/exports/${FILE}.zip`,
      `org/${ORG}/exports/${FILE}.exe`,
      `org/not-a-uuid/exports/${FILE}.zip`,
      `/org/${ORG}/exports/${FILE}.zip`,
    ]) {
      expect(() => assertValidPrivateKey(bad), bad).toThrow("Invalid file key");
    }
  });
});

describe("MemoryPrivateStore", () => {
  it("stores, reads back and removes a file; a missing file reads as null", async () => {
    const store = new MemoryPrivateStore();
    const key = privateKey(ORG, "exports", FILE, "application/zip");
    expect(await store.get(key)).toBeNull();
    await store.put(key, Buffer.from("hello"), "application/zip");
    expect((await store.get(key))?.toString()).toBe("hello");
    await store.remove(key);
    expect(await store.get(key)).toBeNull();
  });
});

describe("LocalDiskPrivateStore", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("round-trips a file under its root and refuses a key outside the pattern", async () => {
    dir = await mkdtemp(join(tmpdir(), "kaleva-private-"));
    const store = new LocalDiskPrivateStore(dir);
    const key = privateKey(ORG, "receipts", FILE, "image/webp");
    await store.put(key, Buffer.from([1, 2, 3]), "image/webp");
    expect([...((await store.get(key)) ?? [])]).toEqual([1, 2, 3]);
    await store.remove(key);
    expect(await store.get(key)).toBeNull();
    await expect(store.put("org/x/../../evil.webp", Buffer.from("x"), "image/webp")).rejects.toThrow(
      "Invalid file key",
    );
  });
});
