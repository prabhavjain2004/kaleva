import { assertValidKey, getFileStore, LocalDiskStore } from "@/lib/storage";
import { registerOperation } from "@/lib/http/pipeline";

/**
 * Serves pictures from the local file store, used when no Vercel Blob token is set. Pictures are public by
 * design, like the Blob store (HLD_3.3.1): they appear on public pages. The key is checked against a strict
 * pattern, so no path outside the store can be reached.
 */
registerOperation({ name: "route:media.file", kind: "route", tenantScoped: false });

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const store = getFileStore();
  if (!(store instanceof LocalDiskStore)) return new Response("Not found", { status: 404 });
  const { path } = await params;
  let key: string;
  try {
    key = assertValidKey(path.join("/"));
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const body = await store.read(key);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
