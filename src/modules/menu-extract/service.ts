import sharp from "sharp";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import type { TenantContext } from "@/modules/access";
import { requireCatalogue } from "@/modules/menu";
import { currentVisionProvider } from "./provider";
import { readMenuImage, visionConfig } from "./vision";
import type { ExtractedPage } from "./shape";

/** The picture sent to the model: long edge at most this many pixels. Enough to read small print, small enough to be quick. */
const MAX_EDGE = 1600;
export const MAX_PAGE_BYTES = 3 * 1024 * 1024;

const UNREADABLE = "We could not open that picture. Use a JPEG, PNG or WebP photo, or a PDF.";

/** Decodes the upload (which also proves it is a picture), straightens it and shrinks it. Nothing is kept. */
async function prepare(upload: Buffer): Promise<Buffer> {
  try {
    const meta = await sharp(upload, { limitInputPixels: 60_000_000 }).metadata();
    if (!meta.format || !["jpeg", "png", "webp"].includes(meta.format)) {
      throw AppError.validation(UNREADABLE);
    }
    return await sharp(upload, { limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.validation(UNREADABLE);
  }
}

/**
 * Reads one page of a menu picture (Tech_3.5.4). It checks the permission, limits how often a person and a restaurant
 * may ask, then returns what the model found. It writes nothing and keeps nothing: the dishes only reach the menu when
 * the owner has reviewed them and imports them through the ordinary import.
 */
export const extractMenuPage = defineService(
  "menu.extractMenuPage",
  async (ctx: TenantContext, upload: Buffer): Promise<ExtractedPage> => {
    requireCatalogue(ctx, "menu.manage");
    const config = visionConfig(await currentVisionProvider(ctx));
    await enforceRateLimit(RULES.menuReadByPerson, ctx.userId);
    await enforceRateLimit(RULES.menuReadByRestaurant, ctx.orgId);
    if (!Buffer.isBuffer(upload) || upload.length === 0 || upload.length > MAX_PAGE_BYTES) {
      throw AppError.validation("This picture is too large. Keep each page under 3 MB.");
    }
    return readMenuImage(await prepare(upload), config);
  },
);
