import { ActionForm, SwitchField, TextField } from "@/components/shared/action-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { describeInterval, type SpecialDay } from "@/modules/tenancy/client";

type Action = React.ComponentProps<typeof ActionForm>["action"];

const dateLabel = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function labelFor(date: string): string {
  return dateLabel.format(new Date(`${date}T00:00:00Z`));
}

function timesFor(day: SpecialDay): string {
  if (day.closed || !day.opensAt || !day.closesAt) return "Closed all day";
  return describeInterval({ weekday: 1, opensAt: day.opensAt, closesAt: day.closesAt });
}

/**
 * Special hours (a festive night, a holiday): one date with its own times, replacing the usual hours on that date. People who
 * may not change hours see the list and nothing else.
 */
export function SpecialHoursCard({
  branchId,
  today,
  days,
  canEdit,
  saveAction,
  removeAction,
}: {
  branchId: string;
  /** Today's date at the outlet, YYYY-MM-DD. Earlier dates cannot be chosen. */
  today: string;
  days: SpecialDay[];
  canEdit: boolean;
  saveAction: Action;
  removeAction: Action;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Special hours</CardTitle>
        <CardDescription>
          Different times for one date, such as a festive night or a holiday. On that date they replace your usual hours. Saving a date again replaces it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {days.length === 0 ? (
          <p className="text-sm text-text-muted">No special dates coming up.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-(--card-radius) border border-border">
            {days.map((d) => (
              <li key={d.date} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="flex flex-col gap-0.5">
                  <p className="font-medium">{labelFor(d.date)}</p>
                  <p className="text-sm text-text-muted">
                    {timesFor(d)}
                    {d.note ? `. ${d.note}` : ""}
                  </p>
                </div>
                {canEdit ? (
                  <ActionForm action={removeAction} submit="Remove" pending="Removing" submitVariant="outline">
                    <input type="hidden" name="branchId" value={branchId} />
                    <input type="hidden" name="date" value={d.date} />
                  </ActionForm>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canEdit ? (
          <ActionForm action={saveAction} submit="Save special hours">
            <input type="hidden" name="branchId" value={branchId} />
            <TextField name="date" label="Date" type="date" min={today} required className="max-w-56" />
            <SwitchField name="closed" label="Closed all day" description="Turn this on for a holiday. Guests cannot order that day." />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField name="opensAt" label="Opens" type="time" defaultValue="18:00" />
              <TextField name="closesAt" label="Closes" type="time" defaultValue="02:00" hint="A time before the opening time means the next morning." />
            </div>
            <TextField name="note" label="Note (optional)" maxLength={80} hint="For your team only, such as Diwali night." />
          </ActionForm>
        ) : (
          <p className="text-sm text-text-muted">Ask an Admin or a manager to add special hours.</p>
        )}
      </CardContent>
    </Card>
  );
}
