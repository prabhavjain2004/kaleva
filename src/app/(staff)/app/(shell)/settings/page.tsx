import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { HandleField } from "@/components/staff/handle-field";
import { ViewSwitch } from "@/components/staff/view-switch";
import { can, reachableBranchIds, requireTenantContext, seesSeveralOutlets } from "@/modules/access";
import { SERVICE_STYLES, VENUE_TYPES, getOnboarding } from "@/modules/onboarding";
import { getCurrentHandle } from "@/modules/publicpage";
import { readOrganization } from "@/modules/tenancy";
import { publicHost, publicPageUrl } from "@/lib/public-url";
import { resolveViewMode } from "../../view-mode";
import { saveHandleAction, saveRestaurantAction } from "./actions";

export const metadata: Metadata = { title: "Restaurant settings" };
export const dynamic = "force-dynamic";

export default async function RestaurantSettingsPage() {
  const ctx = await requireTenantContext();
  const isAdmin = ctx.kind === "admin";
  const canHandle = isAdmin || can(ctx, "settings.manage");
  const scope = { orgId: ctx.orgId, userId: ctx.userId, branchIds: reachableBranchIds(ctx) };
  const view = await resolveViewMode(ctx);
  const [org, handle, profile] = await Promise.all([
    readOrganization(scope),
    getCurrentHandle(ctx),
    isAdmin ? getOnboarding(ctx).then((o) => o.profile) : Promise.resolve(null),
  ]);
  return (
    <>
      {seesSeveralOutlets(ctx, view.multiOutlet) ? (
        <Card>
          <CardHeader>
            <CardTitle>Your view</CardTitle>
            <CardDescription>
              The stakeholder view shows every outlet together: sales, orders and what is happening now, in charts. The outlet
              view is the floor of one outlet. This only changes what you see; you can switch back at any time.
            </CardDescription>
          </CardHeader>
          <CardContent className="max-w-xs">
            <ViewSwitch mode={view.mode} />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Your restaurant</CardTitle>
          <CardDescription>The name guests see on your page and on every bill.</CardDescription>
        </CardHeader>
        <CardContent>
          {profile ? (
            <ActionForm action={saveRestaurantAction}>
              <TextField name="name" label="Restaurant name" defaultValue={profile.name} autoComplete="organization" required />
              <SelectField
                name="venueType"
                label="What kind of place is it?"
                defaultValue={profile.venueType ?? "restaurant"}
                options={VENUE_TYPES.map((v) => ({ value: v.value, label: v.label }))}
              />
              <SelectField
                name="serviceStyle"
                label="How do your guests get their order?"
                defaultValue={profile.serviceStyle ?? "table"}
                options={SERVICE_STYLES.map((v) => ({ value: v.value, label: v.label }))}
              />
            </ActionForm>
          ) : (
            <div className="flex flex-col gap-1">
              <p className="text-lg font-medium">{org?.name}</p>
              <p className="text-sm text-text-muted">Only Admins can change this.</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Page address</CardTitle>
          <CardDescription>
            {handle ? (
              <>
                Guests find you at <span className="font-medium text-text">{publicPageUrl(handle)}</span>
              </>
            ) : (
              "Choose the web address guests will use to find your restaurant."
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canHandle ? (
            <ActionForm action={saveHandleAction} submit={handle ? "Change address" : "Save address"}>
              <HandleField prefix={publicHost()} defaultValue={handle ?? ""} changing={Boolean(handle)} />
            </ActionForm>
          ) : (
            <p className="text-sm text-text-muted">Only Admins can change this.</p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
