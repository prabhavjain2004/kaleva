import { and, desc, eq, lt, or, type AnyColumn, type SQL } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "./errors";

/**
 * Cursor pagination on (created_at, id), newest first (Tech_0.7.5). The cursor is an
 * opaque base64url string. A maximum page size is enforced everywhere.
 */
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

export const pageQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

type Cursor = { t: string; id: string };

export function encodeCursor(createdAt: Date, id: string): string {
  const payload: Cursor = { t: createdAt.toISOString(), id };
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Cursor;
    const createdAt = new Date(parsed.t);
    if (Number.isNaN(createdAt.getTime()) || typeof parsed.id !== "string") throw new Error("bad");
    return { createdAt, id: parsed.id };
  } catch {
    throw AppError.validation("That page link is not valid. Start again from the first page.");
  }
}

/** WHERE fragment that continues after a cursor. Pair with `orderByNewest`. */
export function afterCursor(
  createdAtCol: AnyColumn,
  idCol: AnyColumn,
  cursor?: string,
): SQL | undefined {
  if (!cursor) return undefined;
  const c = decodeCursor(cursor);
  return or(lt(createdAtCol, c.createdAt), and(eq(createdAtCol, c.createdAt), lt(idCol, c.id)));
}

export function orderByNewest(createdAtCol: AnyColumn, idCol: AnyColumn) {
  return [desc(createdAtCol), desc(idCol)] as const;
}

export type Page<T> = { items: T[]; nextCursor: string | null };

/** Fetch `limit + 1` rows and pass them here: returns the page and the cursor for the next one. */
export function toPage<T extends { id: string; createdAt: Date }>(
  rows: T[],
  limit: number,
): Page<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last ? encodeCursor(last.createdAt, last.id) : null };
}
