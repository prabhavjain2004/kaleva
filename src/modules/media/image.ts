import { createHash } from "node:crypto";
import sharp from "sharp";
import { AppError } from "@/lib/errors";

/**
 * Image processing for uploads (Tech_3.3.1). Whatever arrives is decoded, turned upright, shrunk to a
 * sensible size and written again as WebP. Writing it again drops every piece of metadata, including the
 * location a phone camera records (PRD_3.3.1). The bytes we store are never the bytes we were sent.
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_EDGE = 1600;
/** Refuses images that would need huge memory to decode (about 8000 x 5000). */
const MAX_INPUT_PIXELS = 40_000_000;
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

export const BAD_IMAGE = "Use a JPG, PNG or WebP photo.";

export type ProcessedImage = {
  data: Buffer;
  width: number;
  height: number;
  bytes: number;
  contentType: "image/webp";
  hash: string;
};

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  if (input.length === 0) throw AppError.validation(BAD_IMAGE, { file: [BAD_IMAGE] });
  if (input.length > MAX_UPLOAD_BYTES) {
    const message = "This file is too large. Maximum 4 MB after resizing.";
    throw AppError.validation(message, { file: [message] });
  }
  try {
    const source = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" });
    const meta = await source.metadata();
    if (!meta.format || !ALLOWED_FORMATS.has(meta.format) || (meta.pages ?? 1) > 1) {
      throw AppError.validation(BAD_IMAGE, { file: [BAD_IMAGE] });
    }
    const { data, info } = await source
      .rotate()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });
    return {
      data,
      width: info.width,
      height: info.height,
      bytes: data.length,
      contentType: "image/webp",
      hash: createHash("sha256").update(data).digest("hex"),
    };
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.validation(BAD_IMAGE, { file: [BAD_IMAGE] });
  }
}
