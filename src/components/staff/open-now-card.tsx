import { ActionForm } from "@/components/shared/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatInZone } from "@/lib/time";
import type { OpenNowState } from "@/modules/outlets";

type Action = React.ComponentProps<typeof ActionForm>["action"];

/**
 * The "Open now" switch. While it is on, guests can order whatever the opening hours say, until someone switches it off.
 * Shown to Admins and to anyone whose access level lets them change opening hours.
 */
export function OpenNowCard({
  branchId,
  outletName,
  state,
  action,
}: {
  branchId: string;
  outletName?: string | undefined;
  state: OpenNowState;
  action: Action;
}) {
  const since = state.since ? formatInZone(state.since, state.timezone, { dateStyle: "medium", timeStyle: "short" }) : null;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>Open now</CardTitle>
          <Badge tone={state.on ? "success" : "neutral"}>{state.on ? "On" : "Off"}</Badge>
        </div>
        <CardDescription>
          {state.on
            ? `Guests can order${outletName ? ` at ${outletName}` : ""} right now, whatever your opening hours say.${since ? ` Turned on ${since}.` : ""} It stays on until you switch it off.`
            : state.open
              ? "Guests can order now because you are inside your opening hours."
              : "Guests can see the menu but cannot order, because you are outside your opening hours. Use this for a late night or a busy weekend."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ActionForm
          action={action}
          submit={state.on ? "Switch off" : "Open now"}
          pending={state.on ? "Switching off" : "Opening"}
          submitVariant={state.on ? "outline" : "primary"}
        >
          <input type="hidden" name="branchId" value={branchId} />
          <input type="hidden" name="on" value={state.on ? "off" : "on"} />
        </ActionForm>
      </CardContent>
    </Card>
  );
}
