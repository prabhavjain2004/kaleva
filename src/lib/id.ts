import { randomBytes } from "node:crypto";
import { AppError } from "./errors";

/**
 * UUIDv7 generated in the application (Tech_0.3.3): 48-bit millisecond timestamp,
 * version 7, then random bits. Ids sort by creation time, which keeps indexes
 * efficient and lets cursor pagination use them.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);
  bytes[0] = (now / 2 ** 40) & 0xff;
  bytes[1] = (now / 2 ** 32) & 0xff;
  bytes[2] = (now / 2 ** 24) & 0xff;
  bytes[3] = (now / 2 ** 16) & 0xff;
  bytes[4] = (now / 2 ** 8) & 0xff;
  bytes[5] = now & 0xff;
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * An id that arrived from outside (a form field, a query string). Anything that is not a UUID cannot name a row, so it is
 * answered with the same "not found" as a row that does not exist, instead of reaching the database and failing there.
 */
export function requireUuid(value: unknown, what = "item"): string {
  if (!isUuid(value)) throw AppError.notFound(`We could not find that ${what}.`);
  return value;
}
