import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page";
import { withPlatformRole } from "@/lib/db/scope";
import { featureFlags, featureFlagOverrides } from "@/modules/subscriptions";
import { currentPlatformAdmin } from "@/modules/platform";
import { redirect } from "next/navigation";
import { ActionForm, TextField, SwitchField } from "@/components/shared/action-form";
import { setFlagOverrideAction } from "../../actions";

export const metadata: Metadata = {
  title: "Feature Flags | Platform",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

const DEFAULT_FLAGS = [
  {
    key: "customer_phone_verification",
    description: "Customer OTP challenge at checkout",
    defaultBool: false,
  },
  {
    key: "kitchen_station_routing",
    description: "Multi-counter item ticket split routing",
    defaultBool: true,
  },
  {
    key: "online_payments_upi",
    description: "Direct UPI & Card payments on customer mobile checkout",
    defaultBool: false,
  },
  {
    key: "inventory_auto_deduct",
    description: "Automatic stock deduction upon order confirmation",
    defaultBool: false,
  },
];

export default async function PlatformFlagsPage() {
  const admin = await currentPlatformAdmin();
  if (!admin) redirect("/platform/login");

  const { flagsList, overridesList } = await withPlatformRole({}, async (tx) => {
    // Seed default flags if table is empty
    for (const f of DEFAULT_FLAGS) {
      await tx.insert(featureFlags).values(f).onConflictDoNothing({ target: featureFlags.key });
    }

    const fList = await tx.select().from(featureFlags);
    const oList = await tx.select().from(featureFlagOverrides);
    return { flagsList: fList, overridesList: oList };
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Feature Flags"
        description="Global system flags and per-restaurant rollout overrides."
      />

      <Card>
        <CardHeader>
          <CardTitle>Global Flags</CardTitle>
          <CardDescription>
            Controls staged rollout of experimental and regional capabilities.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flag Key</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Default State</TableHead>
                <TableHead>Overrides</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {flagsList.map((flag) => {
                const count = overridesList.filter((o) => o.flagKey === flag.key).length;
                return (
                  <TableRow key={flag.id}>
                    <TableCell className="font-mono font-medium">{flag.key}</TableCell>
                    <TableCell className="text-text-muted">{flag.description}</TableCell>
                    <TableCell>
                      <Badge tone={flag.defaultBool ? "success" : "neutral"}>
                        {flag.defaultBool ? "Enabled by default" : "Disabled by default"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-sm">
                        {count} restaurant{count === 1 ? "" : "s"}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Set Restaurant Override</CardTitle>
          <CardDescription>
            Apply or toggle a feature flag for a specific restaurant organization ID.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActionForm action={setFlagOverrideAction} submit="Save Override">
            <TextField
              name="organizationId"
              label="Restaurant Organization ID"
              hint="UUID of the restaurant"
              required
            />
            <TextField
              name="flagKey"
              label="Feature Flag Key"
              hint="e.g. customer_phone_verification"
              required
            />
            <SwitchField name="enabled" label="Enable Flag for Restaurant" defaultChecked={true} />
          </ActionForm>
        </CardContent>
      </Card>
    </div>
  );
}
