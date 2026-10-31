"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarRange, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { PERIOD_LABELS, PERIOD_PRESETS, type PeriodPreset } from "@/modules/reports/client";

/**
 * The filters of the stakeholder overview: a period and the outlets to include. They live in the address, so a view can be
 * bookmarked or sent to a partner, and the server reads them again on every change. Nothing here grants access: the server
 * keeps only outlets the person may look at.
 */
export function InsightsFilters({
  preset,
  from,
  to,
  available,
  selected,
}: {
  preset: PeriodPreset;
  from: string;
  to: string;
  available: { branchId: string; name: string }[];
  /** Outlet ids in the view. Empty means every outlet. */
  selected: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [custom, setCustom] = useState(preset === "custom");
  const [range, setRange] = useState({ from, to });

  const go = (next: URLSearchParams) => {
    const query = next.toString();
    start(() => router.push(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };
  const withParams = (change: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(params.toString());
    change(p);
    return p;
  };

  const choosePreset = (value: PeriodPreset) => {
    if (value === "custom") {
      setCustom(true);
      return;
    }
    setCustom(false);
    go(withParams((p) => {
      p.set("period", value);
      p.delete("from");
      p.delete("to");
    }));
  };

  const applyCustom = () => {
    if (!range.from || !range.to || range.from > range.to) return;
    go(withParams((p) => {
      p.set("period", "custom");
      p.set("from", range.from);
      p.set("to", range.to);
    }));
  };

  const everyOutlet = selected.length === 0 || selected.length === available.length;
  const toggleOutlet = (id: string) => {
    const current = everyOutlet ? available.map((o) => o.branchId) : selected;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    // Never leave the view empty: unticking the last outlet goes back to all of them.
    go(withParams((p) => {
      if (next.length === 0 || next.length === available.length) p.delete("outlets");
      else p.set("outlets", next.join(","));
    }));
  };

  return (
    <div
      className={cn("flex flex-col gap-3 transition-opacity duration-(--duration-base)", pending && "opacity-70")}
      aria-busy={pending}
    >
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Period">
        {PERIOD_PRESETS.map((value) => {
          const on = custom ? value === "custom" : preset === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              onClick={() => choosePreset(value)}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-(--chip-radius) border px-3.5 text-sm font-medium transition-colors duration-(--duration-fast)",
                on
                  ? "border-transparent bg-primary text-on-primary"
                  : "border-border bg-surface text-text hover:bg-surface-sunken",
              )}
            >
              {value === "custom" ? <CalendarRange className="size-4" aria-hidden="true" /> : null}
              {PERIOD_LABELS[value]}
            </button>
          );
        })}
      </div>

      {custom ? (
        <div className="flex flex-wrap items-end gap-3 rounded-(--card-radius) border border-border bg-surface p-3">
          <label className="flex flex-col gap-1 text-sm text-text-muted">
            From
            <input
              type="date"
              value={range.from}
              max={range.to || undefined}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              className="h-11 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-text-muted">
            To
            <input
              type="date"
              value={range.to}
              min={range.from || undefined}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              className="h-11 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
            />
          </label>
          <button
            type="button"
            onClick={applyCustom}
            disabled={!range.from || !range.to || range.from > range.to}
            className="h-11 rounded-(--button-radius) bg-primary px-4 text-base font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"
          >
            Show
          </button>
          <p className="text-sm text-text-muted">Up to 92 days.</p>
        </div>
      ) : null}

      {available.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Outlets">
          <span className="text-sm text-text-muted">Outlets</span>
          {available.map((o) => {
            const on = everyOutlet || selected.includes(o.branchId);
            return (
              <button
                key={o.branchId}
                type="button"
                aria-pressed={on}
                onClick={() => toggleOutlet(o.branchId)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-1.5 rounded-(--chip-radius) border px-3.5 text-sm font-medium transition-colors duration-(--duration-fast)",
                  on ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-text-muted hover:bg-surface-sunken",
                )}
              >
                {on ? <Check className="size-4" aria-hidden="true" /> : null}
                {o.name}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
