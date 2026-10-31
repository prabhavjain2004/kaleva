import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { serverEnv } from "../env";

/**
 * A file store whose files are never public (exports, expense receipts). Nothing here hands out an address: the
 * app reads a file back with `get` and serves it only after its own checks (signed link, signed-in person, the
 * right restaurant). That is the "signed, expiring link" for these files, so no bucket ever has to be open to the
 * web. A private S3-compatible bucket is used when `S3_PRIVATE_BUCKET` is set next to the usual endpoint and key
 * pair. Without it, local development keeps files in `.data/private`. A deployment with neither has no private
 * store (`getPrivateFileStore` returns null) and each caller decides what that means.
 *
 * Keys look like `org/{organizationId}/exports/{id}.zip`. They are checked against a strict pattern before
 * touching disk or the network.
 */
export interface PrivateFileStore {
  readonly name: string;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

export const PRIVATE_PURPOSES = ["exports", "receipts"] as const;
export type PrivatePurpose = (typeof PRIVATE_PURPOSES)[number];

const PRIVATE_KEY_PATTERN =
  /^org\/[0-9a-f-]{36}\/(exports|receipts)\/[0-9a-f-]{16,64}\.(zip|csv|webp|bin)$/;

export function assertValidPrivateKey(key: string): string {
  if (!PRIVATE_KEY_PATTERN.test(key)) throw new Error("Invalid file key");
  return key;
}

/** The key for one private file. The id is a uuid made by the caller; the extension comes from the content type. */
export function privateKey(
  organizationId: string,
  purpose: PrivatePurpose,
  fileId: string,
  contentType: string,
): string {
  const ext =
    contentType === "application/zip"
      ? "zip"
      : contentType === "text/csv"
        ? "csv"
        : contentType === "image/webp"
          ? "webp"
          : "bin";
  return assertValidPrivateKey(`org/${organizationId}/${purpose}/${fileId}.${ext}`);
}

export class PrivateS3Store implements PrivateFileStore {
  readonly name = "s3-private";
  private readonly client: S3Client;
  constructor(
    config: { endpoint: string; region: string; accessKeyId: string; secretAccessKey: string },
    private readonly bucket: string,
  ) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: assertValidPrivateKey(key),
        Body: body,
        ContentType: contentType,
        CacheControl: "private, no-store",
      }),
    );
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      const out = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: assertValidPrivateKey(key) }),
      );
      if (!out.Body) return null;
      return Buffer.from(await out.Body.transformToByteArray());
    } catch (error) {
      const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
      if (e.name === "NoSuchKey" || e.$metadata?.httpStatusCode === 404) return null;
      throw error;
    }
  }
  async remove(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: assertValidPrivateKey(key) }),
    );
  }
}

/** Files on local disk, for development. Never served by any route on its own. */
export class LocalDiskPrivateStore implements PrivateFileStore {
  readonly name = "local-disk-private";
  readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private pathFor(key: string): string {
    const full = resolve(this.root, assertValidPrivateKey(key));
    if (!full.startsWith(this.root + sep)) throw new Error("Invalid file key");
    return full;
  }
  async put(key: string, body: Buffer, _contentType: string): Promise<void> {
    const target = this.pathFor(key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, body);
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.pathFor(key));
    } catch {
      return null;
    }
  }
  async remove(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
  }
}

/** Keeps files in memory. Used by tests so they leave nothing on disk. */
export class MemoryPrivateStore implements PrivateFileStore {
  readonly name = "memory-private";
  readonly files = new Map<string, { body: Buffer; contentType: string }>();
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.files.set(assertValidPrivateKey(key), { body, contentType });
  }
  async get(key: string): Promise<Buffer | null> {
    return this.files.get(assertValidPrivateKey(key))?.body ?? null;
  }
  async remove(key: string): Promise<void> {
    this.files.delete(key);
  }
}

const globalForStore = globalThis as unknown as {
  __kalevaPrivateStore?: PrivateFileStore | null;
  __kalevaPrivateStoreOverride?: PrivateFileStore | null | undefined;
};

/** Tests swap in a memory store (or null for "no private store"). Pass undefined to restore. */
export function overridePrivateFileStore(store: PrivateFileStore | null | undefined): void {
  globalForStore.__kalevaPrivateStoreOverride = store;
}

/**
 * The private store, or null when this deployment has none. On Vercel the disk is read-only, so the local-disk
 * stand-in is only used off Vercel.
 */
export function getPrivateFileStore(): PrivateFileStore | null {
  if (globalForStore.__kalevaPrivateStoreOverride !== undefined) {
    return globalForStore.__kalevaPrivateStoreOverride;
  }
  if (globalForStore.__kalevaPrivateStore === undefined) {
    const env = serverEnv();
    if (env.S3_PRIVATE_BUCKET) {
      const names = ["AWS_ENDPOINT_URL_S3", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"] as const;
      const missing = names.filter((n) => !env[n]);
      if (missing.length > 0) {
        throw new Error(`Private file storage is half set up. Missing: ${missing.join(", ")}`);
      }
      globalForStore.__kalevaPrivateStore = new PrivateS3Store(
        {
          endpoint: env.AWS_ENDPOINT_URL_S3 as string,
          region: env.AWS_REGION ?? "us-east-1",
          accessKeyId: env.AWS_ACCESS_KEY_ID as string,
          secretAccessKey: env.AWS_SECRET_ACCESS_KEY as string,
        },
        env.S3_PRIVATE_BUCKET,
      );
    } else if (process.env.VERCEL) {
      globalForStore.__kalevaPrivateStore = null;
    } else {
      globalForStore.__kalevaPrivateStore = new LocalDiskPrivateStore(
        env.PRIVATE_MEDIA_DIR ?? join(process.cwd(), ".data", "private"),
      );
    }
  }
  return globalForStore.__kalevaPrivateStore;
}
