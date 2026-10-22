import { unstable_cache } from "next/cache";
import { orgMenuTag } from "./cache";
import { loadPublicRestaurant, type PublicLookup } from "@/modules/publicsite";
import { resolveHandle } from "@/modules/publicpage";

/**
 * A restaurant's public page, cached (Tech_4.1.3). The handle is resolved first (one small lookup) so the cached entry can
 * carry the tags that clear it: the restaurant's menu tag, its page-settings tag and its handle. Editing the menu, the page
 * settings or the address clears the page; otherwise it is rebuilt at most every half minute, which also keeps the open-now
 * wording fresh. The value is plain JSON, so it can be stored. The table menu is never cached.
 */
export const publicPageTag = (organizationId: string) => `publicpage:${organizationId}`;
export const handleTag = (handle: string) => `handle:${handle.toLowerCase()}`;

export async function getPublicPage(handle: string, outlet: string | null): Promise<PublicLookup> {
  const resolved = await resolveHandle(handle);
  if (!resolved) return { kind: "not_found" };
  if (resolved.redirect) return { kind: "redirect", handle: resolved.currentHandle };
  return unstable_cache(() => loadPublicRestaurant(handle, outlet), ["public-restaurant", resolved.currentHandle, outlet ?? ""], {
    tags: [handleTag(resolved.currentHandle), orgMenuTag(resolved.organizationId), publicPageTag(resolved.organizationId)],
    revalidate: 30,
  })();
}
