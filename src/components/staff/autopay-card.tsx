import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/shared/action-form";
import { formatPaise } from "@/lib/money";
import { formatInZone } from "@/lib/time";
import type { AutopayView } from "@/modules/subscriptions";
import { cancelAutopayAction } from "@/app/(staff)/app/(shell)/settings/subscription/actions";

const date = (d: Date | null) => (d ? formatInZone(d, undefined, { dateStyle: "medium" }) : "");

/**
 * Autopay on the plan page: what is approved, when the next charge is, what to do when a charge fails, and how to stop it. Stopping
 * keeps the days already paid for. Only the owner sees the stop button.
 */
export function AutopayCard({ autopay, canManage }: { autopay: AutopayView; canManage: boolean }) {
  const outlets = [...new Set(autopay.lines.map((l) => l.branchName))];
  const stopped = autopay.cancelRequested;
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>Autopay</CardTitle>
          {autopay.status === "halted" ? (
            <Badge tone="danger">Stopped</Badge>
          ) : stopped ? (
            <Badge tone="neutral">Switched off</Badge>
          ) : autopay.status === "pending" ? (
            <Badge tone="warning">Last charge failed</Badge>
          ) : (
            <Badge tone="success">On</Badge>
          )}
        </div>
        <CardDescription>
          {formatPaise(autopay.amountPaise, { trimZeroDecimals: true })} every {autopay.periodDays} days for {outlets.join(", ")}.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {autopay.status === "halted" ? (
          <p className="max-w-prose text-text-muted">
            Autopay stopped because the charges kept failing. Nothing more will be taken. Pay below to keep your plan going, then set
            autopay up again if you would like it.
          </p>
        ) : stopped ? (
          <p className="max-w-prose text-text-muted">
            Autopay is switched off. You will not be charged again, and your plan stays active until the days you paid for end.
          </p>
        ) : autopay.status === "pending" ? (
          <p className="max-w-prose text-text-muted">
            The last charge did not go through. Your bank will try again. Please check that your UPI or card can be charged, or pay
            below.
          </p>
        ) : autopay.status === "authenticated" ? (
          <p className="max-w-prose text-text-muted">
            Autopay is approved. The first charge is {autopay.nextChargeAt ? `on ${date(autopay.nextChargeAt)}, ` : ""}when your
            current time ends, so you never pay twice for the same days.
          </p>
        ) : (
          <p className="max-w-prose text-text-muted">
            {autopay.nextChargeAt ? `The next charge is on ${date(autopay.nextChargeAt)}. ` : ""}You do not need to do anything. You can
            stop autopay at any time and keep the days you have paid for.
          </p>
        )}
        {canManage && !stopped && autopay.status !== "halted" ? (
          <div className="flex flex-col gap-2">
            <ActionForm action={cancelAutopayAction} submit="Stop autopay" pending="Stopping" submitVariant="outline" />
            <p className="max-w-prose text-sm text-text-muted">
              Stopping switches autopay off straight away, so you will not be charged again. You keep every day you have already paid for.
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
