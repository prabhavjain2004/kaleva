import { AppError } from "@/lib/errors";
import { branchesWith, can, type TenantContext } from "@/modules/access";

/**
 * Who may touch the menu (PRD_3.1, Tech_1.4). The catalogue belongs to the whole restaurant, so
 * changing it needs the permission at every outlet: someone who may edit the menu for one outlet
 * only cannot change what the other outlets sell. Outlet-level actions (a price override, sold out)
 * check the permission for that outlet instead.
 */
const DENIED =
  "You do not have access to change the menu. Ask an Admin to update your access level.";

export type CataloguePermission = "menu.manage" | "menu.publish";

export function canCatalogue(ctx: TenantContext, permission: CataloguePermission): boolean {
  return ctx.kind === "admin" || branchesWith(ctx, permission) === "*";
}

export function requireCatalogue(ctx: TenantContext, permission: CataloguePermission): void {
  if (!canCatalogue(ctx, permission)) throw AppError.forbidden(DENIED);
}

/** Viewing the menu needs `menu.view` at any outlet. */
export function requireMenuView(ctx: TenantContext): void {
  if (!can(ctx, "menu.view")) {
    throw AppError.forbidden(
      "You do not have access to the menu. Ask an Admin to update your access level.",
    );
  }
}

export function requireBranchPermission(
  ctx: TenantContext,
  permission: "menu.manage" | "menu.availability" | "menu.view",
  branchId: string,
): void {
  if (!can(ctx, permission, { branchId })) throw AppError.forbidden(DENIED);
}
