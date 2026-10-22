import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PublicPageEditor } from "@/components/staff/public-page-editor";
import { can, forTenant, reachableBranchIds, requireTenantContext } from "@/modules/access";
import { FeaturedPicker } from "@/components/menu/featured-picker";
import { MenuRunnerProvider } from "@/components/menu/use-menu-run";
import { getBuilderMenu, getFeatured } from "@/modules/menu";
import { getMediaViews } from "@/modules/media";
import { getCurrentHandle, getPublicPageSettings } from "@/modules/publicpage";
import { listBranchesInScope, readOrganization } from "@/modules/tenancy";
import { publicPageUrl } from "@/lib/public-url";
import { savePublicPageAction } from "../actions";

export const metadata: Metadata = { title: "Public page" };
export const dynamic = "force-dynamic";

export default async function PublicPageSettingsPage() {
  const ctx = await requireTenantContext();
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const [page, org, handle] = await Promise.all([getPublicPageSettings(ctx), readOrganization(scope), getCurrentHandle(ctx)]);
  const media = await forTenant(ctx, (tx) => getMediaViews(tx, [page.logoMediaId, page.coverMediaId]));
  const logo = page.logoMediaId ? media.get(page.logoMediaId) : undefined;
  const cover = page.coverMediaId ? media.get(page.coverMediaId) : undefined;
  const canEdit = ctx.kind === "admin" || can(ctx, "settings.manage");
  const showFeatured = can(ctx, "menu.view");
  const menu = showFeatured ? await getBuilderMenu(ctx) : null;
  const restaurantList = showFeatured ? await getFeatured(ctx, null) : null;
  const branches = showFeatured ? await listBranchesInScope(scope) : [];
  const outletLists = menu && org?.outletMode === "multi" ? await Promise.all(branches.map(async (o) => ({ id: o.id, name: o.name, list: await getFeatured(ctx, o.id) }))) : [];
  return (
    <div className="flex flex-col gap-6">
    <Card>
      <CardHeader>
        <CardTitle>Public page</CardTitle>
        <CardDescription>
          {handle ? `What guests see at ${publicPageUrl(handle)}.` : "Choose a page address in Restaurant settings so guests can find this page."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PublicPageEditor action={savePublicPageAction} restaurantName={org?.name ?? "Your restaurant"} initial={{ ...page, logo: logo ? { id: logo.id, url: logo.url } : null, cover: cover ? { id: cover.id, url: cover.url } : null }} canEdit={canEdit} />
      </CardContent>
    </Card>
    {menu && restaurantList ? (
      <MenuRunnerProvider>
        <FeaturedPicker
          dishes={menu.items.filter((i) => i.status === "published").map((i) => ({ id: i.id, name: i.name, dietaryMark: i.dietaryMark }))}
          scopes={[{ branchId: null, name: "Whole restaurant", chosen: restaurantList.items.map((i) => i.itemId) }, ...outletLists.map((o) => ({ branchId: o.id, name: o.name, chosen: o.list.items.map((i) => i.itemId) }))]}
          canEdit={canEdit}
        />
      </MenuRunnerProvider>
    ) : null}
    </div>
  );
}
