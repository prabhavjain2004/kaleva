import { cookies } from "next/headers";
import { listOutlets } from "@/modules/outlets";
import type { TenantContext } from "@/modules/access";
import type { BranchDetails } from "@/modules/tenancy";

/**
 * The outlet a staff screen is looking at. The choice lives in a cookie as a convenience; it is checked against the
 * outlets the person can reach on every use, so it carries no authority (UX_1.2.3).
 */
export async function resolveActiveOutlet(ctx: TenantContext): Promise<{ outlets: BranchDetails[]; active: BranchDetails | null }> {
  const outlets = await listOutlets(ctx);
  const wanted = (await cookies()).get("kaleva-outlet")?.value;
  return { outlets, active: outlets.find((o) => o.id === wanted) ?? outlets[0] ?? null };
}
