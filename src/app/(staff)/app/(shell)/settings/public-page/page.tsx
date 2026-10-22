import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PublicPageEditor } from "@/components/staff/public-page-editor";
import { can, reachableBranchIds, requireTenantContext } from "@/modules/access";
import { getCurrentHandle, getPublicPageSettings } from "@/modules/publicpage";
import { readOrganization } from "@/modules/tenancy";
import { publicPageUrl } from "@/lib/public-url";
import { savePublicPageAction } from "../actions";

export const metadata: Metadata = { title: "Public page" };
export const dynamic = "force-dynamic";

export default async function PublicPageSettingsPage() {
  const ctx = await requireTenantContext();
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const [page, org, handle] = await Promise.all([getPublicPageSettings(ctx), readOrganization(scope), getCurrentHandle(ctx)]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Public page</CardTitle>
        <CardDescription>
          {handle ? `What guests see at ${publicPageUrl(handle)}.` : "Choose a page address in Restaurant settings so guests can find this page."} Logo and cover images arrive with the menu images.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <PublicPageEditor action={savePublicPageAction} restaurantName={org?.name ?? "Your restaurant"} initial={page} canEdit={ctx.kind === "admin" || can(ctx, "settings.manage")} />
      </CardContent>
    </Card>
  );
}
