"use client";

import * as React from "react";
import { useState } from "react";
import { History, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { formatInr } from "@/lib/money";
import { historyAction } from "@/app/(staff)/app/(shell)/menu/actions";
import type { HistoryEntry } from "@/modules/menu/client";
import { EmptyState, ErrorState } from "@/components/shared/state-panels";
import { useMenuRun } from "./use-menu-run";

const LABELS: Record<string, string> = {
  name: "Name",
  description: "Description",
  dietaryMark: "Veg or non-veg",
  taxRateName: "Tax rate",
  stationKey: "Kitchen counter",
  status: "Status",
  prices: "Prices",
  pricePaise: "Price",
  size: "Size",
  group: "Extras group",
  when: "Served",
  dishes: "Dishes",
  hidden: "Hidden here",
  categoryId: "Category",
  imageAssetId: "Photo",
  spiceLevel: "Spice level",
  allergens: "Allergens",
  prepMinutes: "Preparation minutes",
};

const MARKS: Record<string, string> = {
  veg: "Vegetarian",
  non_veg: "Non-vegetarian",
  egg: "Contains egg",
};

function show(key: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "none";
  if (key === "pricePaise" && typeof value === "number")
    return formatInr(value, { trimZeroDecimals: true });
  if (key === "dietaryMark" && typeof value === "string") return MARKS[value] ?? value;
  if (key === "prices" && typeof value === "object") {
    return Object.entries(value as Record<string, number>)
      .map(([name, paise]) => `${name} ${formatInr(paise, { trimZeroDecimals: true })}`)
      .join(", ");
  }
  if (Array.isArray(value)) return value.join(", ") || "none";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

/** Plain-words lines for what changed ("Price: ₹180 to ₹200"), built from the stored before and after values. */
export function describeChange(entry: Pick<HistoryEntry, "before" | "after">): string[] {
  const before = (entry.before ?? {}) as Record<string, unknown>;
  const after = (entry.after ?? {}) as Record<string, unknown>;
  return Object.keys(after)
    .filter((k) => k in LABELS && k !== "categoryId" && k !== "imageAssetId")
    .map((k) => {
      const next = show(k, after[k]);
      return k in before
        ? `${LABELS[k]}: ${show(k, before[k])} to ${next}`
        : `${LABELS[k]}: ${next}`;
    });
}

const when = (d: Date) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(d));

/**
 * The history drawer (UX_3.4.2): who changed what and when. Opens from the builder and loads on demand, newest first.
 * Pass `entityId` to limit it to one dish.
 */
export function HistoryDrawer({
  entityId,
  label = "History",
}: {
  entityId?: string;
  label?: string;
}) {
  const { run } = useMenuRun();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async (next: string | null) => {
    setLoading(true);
    setFailed(false);
    const result = await run(
      historyAction,
      { entityId, cursor: next ?? undefined },
      { refresh: false },
    );
    setLoading(false);
    if (result.status !== "ok" || !result.data) {
      setFailed(true);
      return;
    }
    const data = result.data;
    setEntries((list) => (next ? [...(list ?? []), ...data.entries] : data.entries));
    setCursor(data.nextCursor);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void load(null);
      }}
    >
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <History aria-hidden="true" />
          {label}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <div className="flex flex-col gap-1 pr-10">
          <SheetTitle className="text-xl font-semibold">History</SheetTitle>
          <SheetDescription className="text-text-muted">
            Who changed what, newest first.
          </SheetDescription>
        </div>
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {failed ? (
            <ErrorState
              body="We could not load the history."
              action={<Button onClick={() => void load(null)}>Try again</Button>}
            />
          ) : entries === null ? (
            <p role="status" className="flex items-center gap-2 text-text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Loading
            </p>
          ) : entries.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nothing yet"
              body="Changes to the menu appear here as they happen."
            />
          ) : (
            <ol className="flex flex-col gap-3">
              {entries.map((e) => {
                const lines = describeChange(e);
                return (
                  <li
                    key={e.id}
                    className="flex flex-col gap-1 rounded-(--card-radius) border border-border p-3"
                  >
                    <p className="font-medium">
                      {e.label}: {e.entityName}
                    </p>
                    {lines.length > 0 ? (
                      <ul className="text-sm text-text-muted">
                        {lines.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="text-sm text-text-muted">
                      {e.actorName ?? "Someone"} on {when(e.createdAt)}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
          {cursor ? (
            <Button variant="outline" disabled={loading} onClick={() => void load(cursor)}>
              {loading ? "Loading" : "Show older changes"}
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
