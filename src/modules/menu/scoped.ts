import type { Tx } from "@/lib/db";
import { menuTag, orgMenuTag, revalidateTags } from "@/lib/cache";
import { forTenant, type TenantContext } from "@/modules/access";

/**
 * Runs a menu change in the caller's tenant scope and, once it has committed, refreshes the cached pages
 * that show the menu (Tech_3.2.4). Revalidating after the commit means a page is never rebuilt from
 * the old data.
 */

/** A change to the shared catalogue: every outlet's pages are stale. */
export async function mutateCatalogue<T>(
  ctx: TenantContext,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const result = await forTenant(ctx, fn);
  revalidateTags([orgMenuTag(ctx.orgId)]);
  return result;
}

/** A change that applies to one outlet only (an override, a sold-out switch, a schedule at that outlet). */
export async function mutateBranch<T>(
  ctx: TenantContext,
  branchId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const result = await forTenant(ctx, fn);
  revalidateTags([menuTag(branchId)]);
  return result;
}
