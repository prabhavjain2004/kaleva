import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { PageHeader } from "@/components/shared/page";
import { formatInZone } from "@/lib/time";
import { listPlatformAdmins, requirePlatformAdmin } from "@/modules/platform";
import {
  addAdminAction,
  changePasswordAction,
  revokeAdminSessionsAction,
  setAdminStatusAction,
} from "../../actions";

export const metadata: Metadata = {
  title: "Admins | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/** Who can sign in to this console: add a colleague, turn an account off, end sign-ins, change your own password. */
export default async function PlatformAdminsPage() {
  const me = await requirePlatformAdmin();
  const admins = await listPlatformAdmins();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Admins"
        description="The people who can sign in to this console. Every change here is recorded in Activity."
      />

      <Card>
        <CardHeader>
          <CardTitle>Super Admins</CardTitle>
          <CardDescription>
            Turning an account off signs it out at once. The last active admin cannot be turned off.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y divide-border">
            {admins.map((a) => {
              const mine = a.id === me.id;
              return (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {a.name}
                      {mine ? <Badge tone="primary">You</Badge> : null}
                      <Badge tone={a.status === "active" ? "success" : "neutral"}>
                        {a.status === "active" ? "Active" : "Turned off"}
                      </Badge>
                    </p>
                    <p className="truncate text-sm text-text-muted">{a.email}</p>
                    <p className="text-sm text-text-muted">
                      {a.lastSignInAt
                        ? `Last signed in ${formatInZone(a.lastSignInAt)}`
                        : "Never signed in"}{" "}
                      · {a.liveSessions} {a.liveSessions === 1 ? "sign-in" : "sign-ins"} open
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.liveSessions > 0 && !mine ? (
                      <ActionForm
                        action={revokeAdminSessionsAction}
                        submit="Sign out everywhere"
                        pending="Signing out"
                        submitVariant="outline"
                      >
                        <input type="hidden" name="adminId" value={a.id} />
                      </ActionForm>
                    ) : null}
                    {!mine ? (
                      <ActionForm
                        action={setAdminStatusAction}
                        submit={a.status === "active" ? "Turn off" : "Turn on"}
                        pending="Saving"
                        submitVariant={a.status === "active" ? "danger" : "outline"}
                      >
                        <input type="hidden" name="adminId" value={a.id} />
                        <input
                          type="hidden"
                          name="status"
                          value={a.status === "active" ? "disabled" : "active"}
                        />
                      </ActionForm>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add a Super Admin</CardTitle>
            <CardDescription>
              They sign in at /platform/login with this email and password. Give them the password
              privately, and ask them to change it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addAdminAction} submit="Add Super Admin" pending="Adding">
              <TextField name="name" label="Name" autoComplete="off" required />
              <TextField name="email" label="Email" type="email" autoComplete="off" required />
              <TextField
                name="password"
                label="Password"
                type="password"
                autoComplete="new-password"
                hint="At least 12 characters."
                required
              />
            </ActionForm>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Change your password</CardTitle>
            <CardDescription>
              Your other sign-ins are ended. This browser stays signed in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={changePasswordAction} submit="Change password" pending="Changing">
              <TextField
                name="current"
                label="Current password"
                type="password"
                autoComplete="current-password"
                required
              />
              <TextField
                name="next"
                label="New password"
                type="password"
                autoComplete="new-password"
                hint="At least 12 characters."
                required
              />
              <TextField
                name="confirm"
                label="New password again"
                type="password"
                autoComplete="new-password"
                required
              />
            </ActionForm>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
