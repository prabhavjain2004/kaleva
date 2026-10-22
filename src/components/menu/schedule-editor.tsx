"use client";

import * as React from "react";
import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";
import { describeWindows } from "@/modules/menu/client";
import { scheduleAction } from "@/app/(staff)/app/(shell)/menu/actions";
import { useMenuRun } from "./use-menu-run";

type Window = { key: string; days: number[]; start: string; end: string };

const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

let counter = 0;
const nextKey = () => `window-${(counter += 1)}`;

const toTime = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const toMinute = (time: string) => {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
};

/**
 * "Only available at certain times" (UX_3.2.3) for a category or a dish: day buttons and start and end times, with
 * the result written out in words ("Breakfast: Mon to Sat, 7:00 am to 11:00 am"). Times are the outlet's local time.
 */
export function ScheduleEditor({
  target,
  windows,
  canManage,
  label,
}: {
  target: { itemId: string } | { categoryId: string };
  windows: { days: number[]; startMinute: number; endMinute: number }[];
  canManage: boolean;
  /** Names the thing in the summary, for example "Breakfast". */
  label: string;
}) {
  const { run } = useMenuRun();
  const id = useId();
  const [list, setList] = useState<Window[]>(
    windows.map((w) => ({
      key: nextKey(),
      days: w.days,
      start: toTime(w.startMinute),
      end: toTime(w.endMinute),
    })),
  );
  const [enabled, setEnabled] = useState(windows.length > 0);
  const [error, setError] = useState<string | null>(null);

  const current = enabled
    ? list.map((w) => ({
        days: w.days,
        startMinute: toMinute(w.start),
        endMinute: toMinute(w.end),
      }))
    : [];

  const save = async (next: typeof current) => {
    setError(null);
    const result = await run(scheduleAction, {
      ...("itemId" in target ? { itemId: target.itemId } : { categoryId: target.categoryId }),
      windows: JSON.stringify(next),
    });
    if (result.status === "error")
      setError(result.fields?.["days"]?.[0] ?? result.fields?.["endMinute"]?.[0] ?? result.message);
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby={`${id}-title`}>
      <div className="flex items-start gap-3">
        <Switch
          id={`${id}-on`}
          checked={enabled}
          disabled={!canManage}
          onCheckedChange={(on) => {
            setEnabled(on);
            if (on && list.length === 0) {
              setList([
                { key: nextKey(), days: [1, 2, 3, 4, 5, 6, 7], start: "07:00", end: "11:00" },
              ]);
            }
            if (!on) void save([]);
          }}
          aria-describedby={`${id}-summary`}
        />
        <div className="flex flex-col gap-0.5 pt-2.5">
          <Label htmlFor={`${id}-on`} id={`${id}-title`}>
            Only available at certain times
          </Label>
          <p id={`${id}-summary`} className="text-sm text-text-muted">
            {enabled && current.length > 0
              ? `${label}: ${describeWindows(current)}`
              : "Guests can order it whenever the outlet is open."}
          </p>
        </div>
      </div>
      {enabled ? (
        <div className="flex flex-col gap-3 pl-0 sm:pl-16">
          <ul className="flex flex-col gap-3">
            {list.map((w, i) => (
              <li
                key={w.key}
                className="flex flex-col gap-3 rounded-(--card-radius) border border-border p-3"
              >
                <div
                  role="group"
                  aria-label={`Days for time window ${i + 1}`}
                  className="flex flex-wrap gap-1.5"
                >
                  {DAYS.map(([n, name]) => {
                    const on = w.days.includes(n);
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={on}
                        disabled={!canManage}
                        onClick={() =>
                          setList((l) =>
                            l.map((x) =>
                              x.key === w.key
                                ? {
                                    ...x,
                                    days: on
                                      ? x.days.filter((d) => d !== n)
                                      : [...x.days, n].sort((a, b) => a - b),
                                  }
                                : x,
                            ),
                          )
                        }
                        className={cn(
                          "min-h-11 min-w-12 rounded-(--button-radius) border px-2 text-base font-medium",
                          on
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border-strong bg-surface text-text",
                        )}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-s${w.key}`}>From</Label>
                    <input
                      id={`${id}-s${w.key}`}
                      type="time"
                      value={w.start}
                      disabled={!canManage}
                      onChange={(e) =>
                        setList((l) =>
                          l.map((x) => (x.key === w.key ? { ...x, start: e.target.value } : x)),
                        )
                      }
                      className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-e${w.key}`}>To</Label>
                    <input
                      id={`${id}-e${w.key}`}
                      type="time"
                      value={w.end}
                      disabled={!canManage}
                      onChange={(e) =>
                        setList((l) =>
                          l.map((x) => (x.key === w.key ? { ...x, end: e.target.value } : x)),
                        )
                      }
                      className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
                    />
                  </div>
                  {list.length > 1 ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove time window ${i + 1}`}
                      disabled={!canManage}
                      onClick={() => setList((l) => l.filter((x) => x.key !== w.key))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
                {toMinute(w.end) <= toMinute(w.start) && w.start !== w.end ? (
                  <p className="text-sm text-text-muted">
                    This runs past midnight into the next day.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={list.length >= 8}
                onClick={() =>
                  setList((l) => [
                    ...l,
                    { key: nextKey(), days: [1, 2, 3, 4, 5, 6, 7], start: "12:00", end: "15:00" },
                  ])
                }
              >
                <Plus aria-hidden="true" />
                Add another time
              </Button>
              <Button size="sm" onClick={() => void save(current)}>
                Save times
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
