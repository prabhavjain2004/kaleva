"use client";

import { useMemo } from "react";
import { ShieldAlert } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PERMISSIONS,
  isSensitive,
  permissionsByArea,
  summarisePermissions,
  withRequirements,
  withoutDependents,
  type PermissionId,
  type PermissionLimits,
} from "@/modules/access/catalog";

type Def = { label: string; description: string; requires?: readonly string[] };
const def = (id: PermissionId) => PERMISSIONS[id] as Def;

/**
 * The permission editor (UX_1.4.2). Permissions are grouped by area. Turning on a permission turns
 * on the ones it needs (manage brings view), and turning off view turns off what depends on it.
 * Sensitive permissions sit in their own group with a plain warning. A live summary says in plain
 * sentences what the person will be able to do.
 */
export function PermissionMatrix({
  value,
  onChange,
  limits,
  onLimitsChange,
  inventoryEnabled = false,
}: {
  value: PermissionId[];
  onChange: (next: PermissionId[]) => void;
  limits: PermissionLimits;
  onLimitsChange: (next: PermissionLimits) => void;
  inventoryEnabled?: boolean;
}) {
  const groups = useMemo(() => permissionsByArea({ inventoryEnabled }), [inventoryEnabled]);
  const selected = useMemo(() => new Set(value), [value]);
  const summary = useMemo(() => summarisePermissions(value, limits), [value, limits]);

  const toggle = (id: PermissionId, on: boolean) => {
    onChange(on ? withRequirements([...value, id]) : withoutDependents(value, id));
    if (!on && id === "discounts.apply")
      onLimitsChange({ ...limits, "discounts.apply": undefined as never });
  };

  const normal = groups
    .map((g) => ({ ...g, permissions: g.permissions.filter((p) => !isSensitive(p)) }))
    .filter((g) => g.permissions.length > 0);
  const sensitive = groups.flatMap((g) => g.permissions.filter((p) => isSensitive(p)));

  const row = (id: PermissionId) => {
    const d = def(id);
    const inputId = `perm-${id.replace(/\./g, "-")}`;
    const dependent = (d.requires?.length ?? 0) > 0;
    return (
      <li
        key={id}
        className={dependent ? "ml-5 border-l-2 border-border pl-3 sm:ml-6" : undefined}
      >
        <div className="flex items-start gap-1 rounded-(--button-radius) pr-2 hover:bg-surface-sunken">
          <Checkbox
            id={inputId}
            checked={selected.has(id)}
            onCheckedChange={(v) => toggle(id, v === true)}
            aria-describedby={`${inputId}-d`}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 py-2.5">
            <Label htmlFor={inputId} className="cursor-pointer text-base leading-snug">
              {d.label}
            </Label>
            <p id={`${inputId}-d`} className="text-sm leading-snug text-text-muted">
              {d.description}
            </p>
            {id === "discounts.apply" && selected.has(id) ? (
              <div className="mt-2 flex items-center gap-2">
                <Label htmlFor="discount-max" className="text-sm">
                  Give discounts up to
                </Label>
                <Input
                  id="discount-max"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  value={limits["discounts.apply"]?.maxPercent ?? ""}
                  onChange={(e) => {
                    const n = Math.floor(Number(e.target.value));
                    onLimitsChange(
                      Number.isFinite(n) && n > 0
                        ? { ...limits, "discounts.apply": { maxPercent: Math.min(100, n) } }
                        : { ...limits, "discounts.apply": undefined as never },
                    );
                  }}
                  className="w-24"
                />
                <span aria-hidden="true">%</span>
              </div>
            ) : null}
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-6">
        {normal.map((g) => (
          <section
            key={g.area}
            role="group"
            aria-labelledby={`area-${g.area}`}
            className="overflow-hidden rounded-(--card-radius) border border-border bg-surface"
          >
            <h2
              id={`area-${g.area}`}
              className="border-b border-border bg-surface-sunken px-4 py-3 text-lg font-semibold"
            >
              {g.label}
            </h2>
            <ul className="flex flex-col p-2">{g.permissions.map(row)}</ul>
          </section>
        ))}
        {sensitive.length > 0 ? (
          <section
            role="group"
            aria-labelledby="area-sensitive"
            className="overflow-hidden rounded-(--card-radius) border border-warning bg-surface"
          >
            <div className="border-b border-warning bg-surface-sunken px-4 py-3">
              <h2
                id="area-sensitive"
                className="flex items-center gap-2 text-lg font-semibold"
              >
                <ShieldAlert className="size-5 text-warning" aria-hidden="true" /> Sensitive actions
              </h2>
              <p className="pt-0.5 text-sm text-text-muted">
                These can move money, close tables or show private details. Grant them carefully.
              </p>
            </div>
            <ul className="flex flex-col p-2">{sensitive.map(row)}</ul>
          </section>
        ) : null}
      </div>

      <aside
        aria-labelledby="summary-title"
        aria-live="polite"
        className="h-fit rounded-(--card-radius) border border-border bg-surface p-4 lg:sticky lg:top-6"
      >
        <h2 id="summary-title" className="text-lg font-semibold">
          What this person can do
        </h2>
        {summary.can.length === 0 ? (
          <p className="pt-2 text-text-muted">Nothing yet. Turn on what they need.</p>
        ) : (
          <ul className="flex list-disc flex-col gap-1 pt-2 pl-5">
            {summary.can.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        )}
        {summary.cannot.map((s) => (
          <p key={s} className="pt-3 text-sm text-text-muted">
            {s}
          </p>
        ))}
      </aside>
    </div>
  );
}
