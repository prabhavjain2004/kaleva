"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { describeInterval, type HoursInterval } from "@/modules/tenancy/client";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

/**
 * The opening hours editor (UX_2.2.4): a row per weekday with open and close times, "Add another time" for split shifts,
 * "Copy to all days", and closing after midnight shown as "closes 1:00 am next day". With no hours at all the outlet
 * counts as always open. The result travels as one JSON field with the form.
 */
export function HoursEditor({
  branchId,
  initial,
  name = "payload",
}: {
  branchId: string;
  initial: HoursInterval[];
  name?: string;
}) {
  const [items, setItems] = useState<HoursInterval[]>(initial);
  const uid = useId();

  const setDay = (weekday: number, next: HoursInterval[]) =>
    setItems((all) => [...all.filter((i) => i.weekday !== weekday), ...next].sort(order));
  const forDay = (weekday: number) => items.filter((i) => i.weekday === weekday);
  const update = (weekday: number, index: number, patch: Partial<HoursInterval>) =>
    setDay(
      weekday,
      forDay(weekday).map((i, n) => (n === index ? { ...i, ...patch } : i)),
    );

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={name} value={JSON.stringify({ branchId, intervals: items })} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            setItems(DAYS.map((_, d) => ({ weekday: d + 1, opensAt: "09:00", closesAt: "23:00" })))
          }
        >
          Open every day, 9:00 am to 11:00 pm
        </Button>
        {items.length > 0 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setItems([])}>
            Clear all (open all day)
          </Button>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-border rounded-(--card-radius) border border-border">
        {DAYS.map((day, d) => {
          const weekday = d + 1;
          const rows = forDay(weekday);
          return (
            <li key={day} className="flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{day}</p>
                <div className="flex flex-wrap gap-1">
                  {rows.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setItems(
                          DAYS.flatMap((_, n) => rows.map((r) => ({ ...r, weekday: n + 1 }))),
                        )
                      }
                    >
                      Copy to all days
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setDay(weekday, [
                        ...rows,
                        rows.length === 0
                          ? { weekday, opensAt: "09:00", closesAt: "23:00" }
                          : { weekday, opensAt: "18:00", closesAt: "23:00" },
                      ])
                    }
                  >
                    <Plus aria-hidden="true" />
                    {rows.length === 0 ? "Add hours" : "Add another time"}
                  </Button>
                </div>
              </div>
              {rows.length === 0 ? (
                <p className="text-sm text-text-muted">No hours set for this day.</p>
              ) : null}
              {rows.map((r, n) => (
                <div key={n} className="flex flex-wrap items-end gap-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${uid}-${weekday}-${n}-open`}>Opens</Label>
                    <Input
                      id={`${uid}-${weekday}-${n}-open`}
                      type="time"
                      value={r.opensAt}
                      onChange={(e) => update(weekday, n, { opensAt: e.target.value })}
                      className="w-36"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`${uid}-${weekday}-${n}-close`}>Closes</Label>
                    <Input
                      id={`${uid}-${weekday}-${n}-close`}
                      type="time"
                      value={r.closesAt}
                      onChange={(e) => update(weekday, n, { closesAt: e.target.value })}
                      className="w-36"
                    />
                  </div>
                  <p className="pb-3 text-sm text-text-muted">
                    {r.opensAt && r.closesAt ? describeSafe(r) : ""}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove this time on ${day}`}
                    onClick={() =>
                      setDay(
                        weekday,
                        rows.filter((_, i) => i !== n),
                      )
                    }
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function order(a: HoursInterval, b: HoursInterval): number {
  return a.weekday - b.weekday || a.opensAt.localeCompare(b.opensAt);
}

function describeSafe(i: HoursInterval): string {
  try {
    return describeInterval(i);
  } catch {
    return "";
  }
}
