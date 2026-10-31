import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { del, put } from "@vercel/blob";
import { serverEnv } from "../env";
import { s3ObjectUrl, s3PublicBase } from "./s3-url";

export * from "./private";

/**
 * File storage behind an interface (Tech_3.3.1, PRD_0.7.4). A public S3-compatible bucket (for example Neon) is used
 * when its endpoint, key pair and S3_BUCKET are set. Otherwise the Vercel Blob adapter (public reads)
 * is used when BLOB_READ_WRITE_TOKEN is set. With neither, a local-disk stand-in keeps files in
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

/**
 * Any S3-compatible bucket, for example a public Neon bucket (path-style addressing, reads open to anyone, writes need
 * the key pair). The bucket must allow public reads: the address saved with each picture is the one guests load.
 */
export class S3Store implements FileStore {
  readonly name = "s3";
  private readonly client: S3Client;
  constructor(
    config: { endpoint: string; region: string; accessKeyId: string; secretAccessKey: string },
    private readonly bucket: string,
    private readonly publicBase: URL,
  ) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      // Newer SDKs add checksum headers to every request; S3-compatible stores do not always accept them.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  async put(key: string, body: Buffer, contentType: string): Promise<{ url: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: assertValidKey(key),
        Body: body,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      }),
    );
    return { url: s3ObjectUrl(this.publicBase, key) };
  }
  async remove(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: assertValidKey(key) }),
    );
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
    const base = s3PublicBase(env);
    // A half-filled bucket setting must not break a build (the AWS_* names can also come from elsewhere), so it is
    // caught here, when a file is first stored, with the names that are missing.
    const s3Names = [
      "AWS_ENDPOINT_URL_S3",
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
      "S3_BUCKET",
    ] as const;
    const s3Missing = s3Names.filter((n) => !env[n]);
    if (s3Missing.length > 0 && s3Missing.length < s3Names.length && env.S3_BUCKET) {
      throw new Error(`S3 file storage is half set up. Missing: ${s3Missing.join(", ")}`);
    }
    if (
      env.AWS_ENDPOINT_URL_S3 &&
      env.AWS_ACCESS_KEY_ID &&
      env.AWS_SECRET_ACCESS_KEY &&
      env.S3_BUCKET
    ) {
      if (!base)
        throw new Error("S3_PUBLIC_URL_BASE or AWS_ENDPOINT_URL_S3 is not a valid web address");
      globalForStore.__kalevaStore = new S3Store(
        {
          endpoint: env.AWS_ENDPOINT_URL_S3,
          region: env.AWS_REGION ?? "us-east-1",
          accessKeyId: env.AWS_ACCESS_KEY_ID,
          secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
        },
        env.S3_BUCKET,
        base,
      );
      return globalForStore.__kalevaStore;
    }
    // Vercel's disk is read-only, so the local-disk stand-in can never work there. Say so instead of failing on a write.
    if (process.env.VERCEL && !env.BLOB_READ_WRITE_TOKEN) {
      throw new Error(
        "File storage is not set up: set the S3 bucket variables (S3_BUCKET and friends) or BLOB_READ_WRITE_TOKEN on this deployment",
      );
    }
    globalForStore.__kalevaStore = env.BLOB_READ_WRITE_TOKEN
      ? new BlobStore(env.BLOB_READ_WRITE_TOKEN)
      : new LocalDiskStore(env.MEDIA_DIR ?? join(process.cwd(), ".data", "media"));
  }
  return globalForStore.__kalevaStore;
}
