import { and, eq, inArray, lt } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { isUuid } from "@/lib/id";
import { logger } from "@/lib/observability/logger";
import { getFileStore } from "@/lib/storage";
import { branchesWith, can, forTenant, type TenantContext } from "@/modules/access";
import { processImage } from "./image";
import { mediaAssets } from "./schema";

/**
 * Uploads and cleanup (Tech_3.3.1, Tech_3.3.3). Writing a file needs a signed-in person who may edit the
 * thing the picture is for; the type, size and path are decided here and never by the browser.
 */
export type MediaPurpose = "menu" | "brand";

export type MediaView = { id: string; url: string; width: number; height: number };

function canUpload(ctx: TenantContext, purpose: MediaPurpose): boolean {
  if (ctx.kind === "admin") return true;
  return purpose === "menu"
    ? branchesWith(ctx, "menu.manage") === "*"
    : can(ctx, "settings.manage");
}

function toView(r: typeof mediaAssets.$inferSelect): MediaView {
  return { id: r.id, url: r.url, width: r.width, height: r.height };
}

function errorCode(error: unknown): string | undefined {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code ?? e?.cause?.code;
}

const NOT_AVAILABLE = "That picture is not available.";

export const uploadImage = defineService(
  "media.uploadImage",
  async (ctx: TenantContext, purpose: MediaPurpose, bytes: Buffer): Promise<MediaView> => {
    if (purpose !== "menu" && purpose !== "brand") {
      throw AppError.validation("Choose where this picture is used.");
    }
    if (!canUpload(ctx, purpose)) {
      throw AppError.forbidden(
        "You do not have access to upload pictures. Ask an Admin to update your access level.",
      );
    }
    const image = await processImage(bytes);
    const findByHash = () =>
      forTenant(ctx, async (tx) => {
        const [row] = await tx
          .select()
          .from(mediaAssets)
          .where(eq(mediaAssets.contentHash, image.hash))
          .limit(1);
        return row;
      });
    const existing = await findByHash();
    if (existing) return toView(existing);

    // The path always starts with the organisation, whatever the browser sent (Tech_3.3.1).
    const key = `org/${ctx.orgId}/${purpose}/${image.hash}.webp`;
    const store = getFileStore();
    const stored = await store.put(key, image.data, image.contentType);
    try {
      return await forTenant(ctx, async (tx) => {
        const [row] = await tx
          .insert(mediaAssets)
          .values({
            organizationId: ctx.orgId,
            key,
            url: stored.url,
            contentType: image.contentType,
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            contentHash: image.hash,
            purpose,
            createdBy: ctx.userId,
          })
          .returning();
        if (!row) throw new Error("Media insert returned no row");
        return toView(row);
      });
    } catch (error) {
      if (errorCode(error) === "23505") {
        // Two identical uploads at once: the file is the same, so use the row that won.
        const winner = await findByHash();
        if (winner) return toView(winner);
      }
      await store.remove(key, stored.url).catch(() => undefined);
      throw error;
    }
  },
);

/** Public URLs for a set of asset ids, inside an already scoped transaction (menus, public pages). */
export async function getMediaViews(
  tx: Tx,
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, MediaView>> {
  const wanted = [...new Set(ids.filter((i): i is string => !!i && isUuid(i)))];
  if (wanted.length === 0) return new Map();
  const rows = await tx.select().from(mediaAssets).where(inArray(mediaAssets.id, wanted));
  return new Map(rows.map((r) => [r.id, toView(r)]));
}

/** Refuses an asset id that is not this restaurant's own, so a form cannot point at another file. */
export async function assertOwnMedia(tx: Tx, id: string | null | undefined): Promise<void> {
  if (!id) return;
  if (!isUuid(id)) throw AppError.validation(NOT_AVAILABLE, { image: [NOT_AVAILABLE] });
  const [row] = await tx
    .select({ id: mediaAssets.id })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
    .limit(1);
  if (!row) throw AppError.validation(NOT_AVAILABLE, { image: [NOT_AVAILABLE] });
}

export const UNUSED_ASSET_DAYS = 7;

/**
 * Deletes pictures that were uploaded more than a week ago and that nothing uses (Tech_3.3.3). "Nothing uses"
 * is decided by the database: every table that shows a picture points at it with a foreign key, so deleting a
 * used asset is refused and we simply move on. Runs across restaurants, so it uses the system scope.
 */
export async function cleanupUnusedAssets(
  now: Date = new Date(),
  days: number = UNUSED_ASSET_DAYS,
): Promise<{ checked: number; deleted: number }> {
  const cutoff = new Date(now.getTime() - days * 24 * 3_600_000);
  const store = getFileStore();
  const candidates = await withScope({ system: true }, (tx) =>
    tx.select().from(mediaAssets).where(lt(mediaAssets.createdAt, cutoff)).limit(500),
  );
  let deleted = 0;
  for (const asset of candidates) {
    const removed = await withScope({ system: true }, async (tx) => {
      try {
        const rows = await tx
          .delete(mediaAssets)
          .where(and(eq(mediaAssets.id, asset.id), lt(mediaAssets.createdAt, cutoff)))
          .returning({ id: mediaAssets.id });
        return rows.length > 0;
      } catch (error) {
        if (errorCode(error) === "23503") return false; // still in use
        throw error;
      }
    });
    if (removed) {
      deleted += 1;
      await store.remove(asset.key, asset.url).catch((error) =>
        logger.warn("could not remove stored file", {
          key: asset.key,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }
  return { checked: candidates.length, deleted };
}
