import { revalidateTag } from "next/cache";
import { logger } from "./observability/logger";

/**
 * Cache tags for pages built from the menu (Tech_3.2.4). A public page that shows an outlet's menu is
 * cached under both tags: `menu:{branchId}` for changes that apply to one outlet (an override, a sold-out
 * switch) and `menu-org:{organizationId}` for changes to the shared catalogue.
 */
export const menuTag = (branchId: string) => `menu:${branchId}`;
export const orgMenuTag = (organizationId: string) => `menu-org:${organizationId}`;

/**
 * Marks the tagged pages stale after a change has been committed. Outside a Next.js request (tests,
 * scripts, background jobs) there is nothing cached to refresh, so the call is quietly skipped.
 */
export function revalidateTags(tags: readonly string[]): void {
  for (const tag of new Set(tags)) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch (error) {
      logger.debug("cache revalidation skipped", {
        tag,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
