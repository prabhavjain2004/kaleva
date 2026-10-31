import type { Metadata } from "next";
import { UserRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { EmptyState } from "@/components/shared/state-panels";
import { listSwitchableStaff, requireTenantContext, resolveStaffRequest } from "@/modules/access";
import { lockDeviceAction, switchStaffAction } from "./actions";

export const metadata: Metadata = { title: "Switch user" };
export const dynamic = "force-dynamic";

/**
 * Switch user (shared devices). Tap a name, type the PIN, and every order and action from then on is theirs. The device keeps the
 * account it was signed in with underneath, so going back needs no password.
 */
export default async function SwitchUserPage() {
  const ctx = await requireTenantContext();
  const req = await resolveStaffRequest();
  const people = await listSwitchableStaff(ctx);
  const acting = req?.acting;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Switch user"
        description="Take over this device with your own PIN, so your name is on what you do. Nobody needs a device of their own."
      />
      {acting ? (
        <Card>
          <CardHeader>
            <CardTitle>You are {acting.name}</CardTitle>
            <CardDescription>This device is signed in as {acting.baseName}.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm
              action={lockDeviceAction}
              submit={`Go back to ${acting.baseName}`}
              pending="Switching"
              submitVariant="outline"
            />
          </CardContent>
        </Card>
      ) : null}
      {people.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title="No one has a PIN yet"
          body="An Admin sets a PIN for each team member under Settings, Shared-device PINs."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {people.map((p) => (
            <Card key={p.userId}>
              <CardHeader>
                <CardTitle>{p.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <ActionForm action={switchStaffAction} submit={`Switch to ${p.name}`} pending="Checking">
                  <input type="hidden" name="userId" value={p.userId} />
                  <TextField
                    name="pin"
                    label="PIN"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    hint="4 to 6 digits."
                  />
                </ActionForm>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
