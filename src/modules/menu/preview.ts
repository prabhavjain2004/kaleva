import { defineService } from "@/lib/http/pipeline";
import { forTenant, type TenantContext } from "@/modules/access";
import { getMediaViews, type MediaView } from "@/modules/media";
import { assertBranchVisible, getBranchDetails } from "@/modules/tenancy";
import { AppError } from "@/lib/errors";
import { loadEffectiveMenu, type EffectiveMenu } from "./effective";
import { requireBranchPermission } from "./guard";

/**
 * Staff preview (Tech_3.4.2, UX_3.4.1): the menu as one outlet would show it at a chosen time. Unlike the
 * customer view, drafts and hidden dishes are included and flagged, so staff can see what publishing will
 * change. It needs the menu permission for that outlet and is never served to guests.
 */
export type PreviewMenu = {
  branchId: string;
  branchName: string;
  menu: EffectiveMenu;
  media: Record<string, MediaView>;
};

export const getPreviewMenu = defineService(
  "menu.getPreviewMenu",
  async (ctx: TenantContext, branchId: string, at?: Date): Promise<PreviewMenu> => {
    requireBranchPermission(ctx, "menu.view", branchId);
    if (at !== undefined && Number.isNaN(at.getTime()))
      throw AppError.validation("Choose a valid time.");
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const branch = await getBranchDetails(tx, branchId);
      const menu = await loadEffectiveMenu(tx, branchId, at ?? new Date());
      const media = await getMediaViews(
        tx,
        menu.items.map((i) => i.imageAssetId),
      );
      return {
        branchId,
        branchName: branch?.name ?? "Outlet",
        menu,
        media: Object.fromEntries(media),
      };
    });
  },
);
