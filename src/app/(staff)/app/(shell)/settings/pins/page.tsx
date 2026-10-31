import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { NoAccess } from "@/components/shared/page";
import { can, listPinStatus, requireTenantContext } from "@/modules/access";
import { clearPinAction, setPinAction } from "./actions";

export const metadata: Metadata = { title: "Shared-device PINs" };
export const dynamic = "force-dynamic";

/**
 * Shared-device PINs. Waiters and other team members share one tablet and take it over with their own PIN, so orders carry the
 * right name. There is no charge for any number of team members or devices.
 */
export default async function PinsPage() {
  const ctx = await requireTenantContext();
  if (ctx.kind !== "admin" && !can(ctx, "staff.manage")) return <NoAccess area="Shared-device PINs" />;
  const people = await listPinStatus(ctx);
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Shared-device PINs</CardTitle>
          <CardDescription>
            Give each team member a PIN of 4 to 6 digits. They tap their name on a shared tablet, type it, and from then on their name
            is on every order they take. Admins sign in with their password instead. Five wrong tries lock a PIN for 15 minutes.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          {people.length === 0 ? (
            <p className="py-2 text-sm text-text-muted">No team members yet. Invite them under Team.</p>
          ) : null}
          {people.map((p) => (
            <div key={p.userId} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex items-center gap-2">
                <span className="font-medium">{p.name}</span>
                <Badge tone={p.hasPin ? "success" : "neutral"}>{p.hasPin ? "Has a PIN" : "No PIN"}</Badge>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <ActionForm
                  action={setPinAction}
                  submit={p.hasPin ? "Change PIN" : "Set PIN"}
                  pending="Saving"
                  className="flex-row items-end"
                >
                  <input type="hidden" name="userId" value={p.userId} />
                  <TextField name="pin" label="New PIN" type="password" inputMode="numeric" autoComplete="off" maxLength={6} />
                </ActionForm>
                {p.hasPin ? (
                  <ActionForm action={clearPinAction} submit="Remove PIN" pending="Removing" submitVariant="outline">
                    <input type="hidden" name="userId" value={p.userId} />
                  </ActionForm>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
