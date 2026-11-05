import type { Metadata } from "next";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextAreaField, TextField } from "@/components/shared/action-form";
import { NoAccess } from "@/components/shared/page";
import { canAdminOnly, requireTenantContext } from "@/modules/access";
import { readOrganization } from "@/modules/tenancy";
import { cancelDeletionAction, exportDataAction, requestDeletionAction } from "../actions";

export const metadata: Metadata = { title: "Your data" };
export const dynamic = "force-dynamic";

/**
 * Your data: download a copy of the restaurant's data, or close the restaurant. These used to sit at the bottom of the plan
 * screen, where they were easy to hit by mistake and hard to find. Admins only.
 */
export default async function DataSettingsPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin") return <NoAccess area="Your data" />;
  const org = await readOrganization(ctx);
  const canManage = canAdminOnly(ctx, "subscription.manage");

  return (
    <div className="flex flex-col gap-6">
      {org?.status === "pending_deletion" ? (
        <div className="flex flex-wrap items-center gap-3 rounded-(--card-radius) border border-warning/40 bg-warning/10 p-4">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <span>This restaurant is scheduled for deletion. There is a 30-day grace period.</span>
          <ActionForm action={cancelDeletionAction} submit="Cancel deletion" />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Download your data</CardTitle>
          <CardDescription>
            Get a copy of your restaurant profile, outlets, menu, orders and bills. You can always do this, even when your plan has
            ended.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={exportDataAction} submit="Download JSON export" />
        </CardContent>
      </Card>

      {canManage && org?.status !== "pending_deletion" ? (
        <Card className="border-danger/30">
          <CardHeader>
            <div className="flex items-center gap-2 text-danger">
              <ShieldAlert className="size-5" aria-hidden="true" />
              <CardTitle>Delete this restaurant</CardTitle>
            </div>
            <CardDescription>
              This starts a 30-day grace period. You can cancel it at any time during that period. Financial records are kept for
              legal reasons. Nothing is ever deleted just because a plan ended.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={requestDeletionAction} submit="Request deletion" submitVariant="danger">
              <TextAreaField name="reason" label="Reason for deletion" hint="At least 10 characters." required />
              <TextField name="confirmedName" label={`Type "${org?.name}" to confirm`} required autoComplete="off" />
            </ActionForm>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
