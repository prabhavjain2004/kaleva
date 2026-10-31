import { cookies } from "next/headers";
import { reachableBranchIds, viewModeFor, type TenantContext, type ViewMode } from "@/modules/access";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";

export const VIEW_COOKIE = "kaleva-view";

/**
 * Whether the restaurant runs several outlets and which half of the app this person is in. The choice lives in a cookie as
 * a convenience; `viewModeFor` checks it against the permissions the person holds on every use, so it carries no authority.
 */
export async function resolveViewMode(
  ctx: TenantContext,
): Promise<{ multiOutlet: boolean; mode: ViewMode; preferred: string | null }> {
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const [org, outlets] = await Promise.all([readOrganization(scope), listBranchesInScope(scope)]);
  const multiOutlet = org?.outletMode === "multi" && outlets.length > 1;
  const preferred = (await cookies()).get(VIEW_COOKIE)?.value ?? null;
  return { multiOutlet, mode: viewModeFor(ctx, multiOutlet, preferred), preferred };
}
