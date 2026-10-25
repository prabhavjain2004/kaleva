import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { del, put } from "@vercel/blob";
import { serverEnv } from "../env";

/**
 * File storage behind an interface (Tech_3.3.1, PRD_0.7.4). The real adapter (Vercel Blob, public reads)
 * is used when BLOB_READ_WRITE_TOKEN is set. Without a token a local-disk stand-in keeps files in
 * `.data/media` and serves them through `/api/media/file/...`, so the whole product runs with no account.
 *
 * Keys look like `org/{organizationId}/menu/{hash}.webp`. Callers build keys; the store never trusts
 * them: keys are checked against a strict pattern before touching disk or the network.
 */
export interface FileStore {
  readonly name: string;
  put(key: string, body: Buffer, contentType: string): Promise<{ url: string }>;
  remove(key: string, url: string): Promise<void>;
}

const KEY_PATTERN = /^org\/[0-9a-f-]{36}\/[a-z]+\/[0-9a-f]{16,64}\.(webp|jpg|png)$/;

export function assertValidKey(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new Error("Invalid file key");
  return key;
}

class BlobStore implements FileStore {
  readonly name = "vercel-blob";
  constructor(private readonly token: string) {}
  async put(key: string, body: Buffer, contentType: string): Promise<{ url: string }> {
    const result = await put(assertValidKey(key), body, {
      access: "public",
      token: this.token,
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60 * 60 * 24 * 365,
    });
    return { url: result.url };
  }
  async remove(_key: string, url: string): Promise<void> {
    await del(url, { token: this.token });
  }
}

export const LOCAL_URL_PREFIX = "/api/media/file/";

/** Files on local disk, for development and for running with no Blob account. */
export class LocalDiskStore implements FileStore {
  readonly name = "local-disk";
  readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private pathFor(key: string): string {
    const full = resolve(this.root, assertValidKey(key));
    if (!full.startsWith(this.root + sep)) throw new Error("Invalid file key");
    return full;
  }
  async put(key: string, body: Buffer, _contentType: string): Promise<{ url: string }> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
    return { url: `${LOCAL_URL_PREFIX}${key}` };
  }
  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch {
      return null;
    }
  }
}

/** Keeps files in memory. Used by tests so they leave nothing on disk. */
export class MemoryFileStore implements FileStore {
  readonly name = "memory";
  readonly files = new Map<string, { body: Buffer; contentType: string }>();
  async put(key: string, body: Buffer, contentType: string): Promise<{ url: string }> {
    this.files.set(assertValidKey(key), { body, contentType });
    return { url: `${LOCAL_URL_PREFIX}${key}` };
  }
  async remove(key: string): Promise<void> {
    this.files.delete(key);
  }
}

const globalForStore = globalThis as unknown as {
  __kalevaStore?: FileStore;
  __kalevaStoreOverride?: FileStore | undefined;
};

/** Tests swap in a memory store. Pass undefined to restore. */
export function overrideFileStore(store: FileStore | undefined): void {
  globalForStore.__kalevaStoreOverride = store;
}

export function getFileStore(): FileStore {
  if (globalForStore.__kalevaStoreOverride) return globalForStore.__kalevaStoreOverride;
  if (!globalForStore.__kalevaStore) {
    const env = serverEnv();
    // Vercel's disk is read-only, so the local-disk stand-in can never work there. Say so instead of failing on a write.
    if (process.env.VERCEL && !env.BLOB_READ_WRITE_TOKEN) {
      throw new Error(
        "File storage is not set up: BLOB_READ_WRITE_TOKEN is missing on this deployment",
      );
    }
    globalForStore.__kalevaStore = env.BLOB_READ_WRITE_TOKEN
      ? new BlobStore(env.BLOB_READ_WRITE_TOKEN)
      : new LocalDiskStore(env.MEDIA_DIR ?? join(process.cwd(), ".data", "media"));
  }
  return globalForStore.__kalevaStore;
}
