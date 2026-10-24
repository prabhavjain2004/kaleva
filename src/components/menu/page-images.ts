/**
 * Turns what the owner picks (photos and PDFs) into page images small enough to send, in the browser. The pictures
 * never leave the device until the owner has chosen them, and a PDF is drawn page by page here so the server only
 * ever handles pictures.
 */
export const MAX_PAGES = 10;
const MAX_EDGE = 1600;
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type PageImage = { label: string; blob: Blob };
export type Prepared = { pages: PageImage[]; problems: string[]; cutOff: boolean };

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const isImage = (file: File) =>
  IMAGE_TYPES.includes(file.type) || (!file.type && /\.(jpe?g|png|webp)$/i.test(file.name));

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not make the picture."))),
      "image/jpeg",
      0.85,
    ),
  );
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not make the picture.");
  // JPEG has no transparency; a transparent page would come out black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

async function photoToPage(file: File): Promise<PageImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = newCanvas(bitmap.width * scale, bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { label: file.name, blob: await toJpeg(canvas) };
  } finally {
    bitmap.close();
  }
}

async function pdfToPages(
  file: File,
  room: number,
): Promise<{ pages: PageImage[]; cutOff: boolean }> {
  // Loaded only when a PDF is chosen, so the library stays out of the page for everyone else.
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const document_ = await task.promise;
  try {
    const count = Math.min(document_.numPages, room);
    const pages: PageImage[] = [];
    for (let n = 1; n <= count; n += 1) {
      const page = await document_.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(4, MAX_EDGE / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = newCanvas(viewport.width, viewport.height);
      await page.render({ canvas, viewport }).promise;
      pages.push({ label: `${file.name}, page ${n}`, blob: await toJpeg(canvas) });
      page.cleanup();
    }
    return { pages, cutOff: document_.numPages > count };
  } finally {
    await task.destroy();
  }
}

/** Prepares up to {@link MAX_PAGES} pages from the chosen files, in the order chosen. Problems are plain sentences. */
export async function preparePages(files: readonly File[]): Promise<Prepared> {
  const pages: PageImage[] = [];
  const problems: string[] = [];
  let cutOff = false;
  for (const file of files) {
    if (pages.length >= MAX_PAGES) {
      cutOff = true;
      break;
    }
    if (file.size > MAX_FILE_BYTES) {
      problems.push(`${file.name} is too large. Keep each file under 25 MB.`);
      continue;
    }
    try {
      if (isPdf(file)) {
        const result = await pdfToPages(file, MAX_PAGES - pages.length);
        pages.push(...result.pages);
        cutOff ||= result.cutOff;
      } else if (isImage(file)) {
        pages.push(await photoToPage(file));
      } else {
        problems.push(`${file.name} is not a photo or a PDF. Use JPEG, PNG, WebP or PDF.`);
      }
    } catch (error) {
      const locked = error instanceof Error && error.name === "PasswordException";
      problems.push(
        locked
          ? `${file.name} is locked with a password. Save an unlocked copy and try again.`
          : `We could not open ${file.name}. Try another copy of it.`,
      );
    }
  }
  return { pages, problems, cutOff };
}
