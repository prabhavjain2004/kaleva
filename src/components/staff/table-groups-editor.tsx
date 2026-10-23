"use client";

import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useFormState } from "@/components/shared/action-form";
import { fieldError } from "@/components/shared/form";
import { MAX_GROUPS, describeTotals, summarizeGroups, type TableGroupDraft } from "@/modules/tables/client";

/**
 * The Tables step of setup: a row for each size of table ("5 tables with 4 seats", "6 tables with 6 seats"). Tables are
 * numbered straight through, and the line under the rows says how many tables and seats that makes. The rows travel as
 * one JSON field with the form, like the opening hours editor.
 */
export function TableGroupsEditor({
  name = "groups",
  initial = [{ count: "10", seats: "4", area: "" }],
}: {
  name?: string;
  initial?: TableGroupDraft[];
}) {
  const [rows, setRows] = useState<TableGroupDraft[]>(initial);
  const state = useFormState();
  const uid = useId();
  const summary = summarizeGroups(rows);
  const error = fieldError(state, name);

  const update = (index: number, patch: Partial<TableGroupDraft>) =>
    setRows((all) => all.map((r, n) => (n === index ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name={name} value={JSON.stringify(rows)} />
      <ul className="flex flex-col gap-3">
        {rows.map((row, n) => {
          const range = summary.ranges[n];
          const id = `${uid}-${n}`;
          return (
            <li key={n} className="flex flex-col gap-2 rounded-(--card-radius) border border-border p-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end">
                <Field label={n === 0 ? "How many tables?" : "How many more tables?"} htmlFor={`${id}-count`}>
                  <Input
                    id={`${id}-count`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={row.count}
                    onChange={(e) => update(n, { count: e.target.value })}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? `${uid}-error` : undefined}
                  />
                </Field>
                <Field label="Seats at each" htmlFor={`${id}-seats`}>
                  <Input
                    id={`${id}-seats`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={row.seats}
                    onChange={(e) => update(n, { seats: e.target.value })}
                  />
                </Field>
                <Field label="Area (optional)" htmlFor={`${id}-area`}>
                  <Input
                    id={`${id}-area`}
                    placeholder="Indoor"
                    autoComplete="off"
                    value={row.area}
                    onChange={(e) => update(n, { area: e.target.value })}
                  />
                </Field>
                {rows.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove row ${n + 1}`}
                    onClick={() => setRows((all) => all.filter((_, i) => i !== n))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
              {range ? (
                <p className="text-sm text-text-muted">{range.from === range.to ? `Table ${range.from}` : `Table ${range.from} to Table ${range.to}`}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rows.length < MAX_GROUPS ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setRows((all) => [...all, { count: "", seats: "", area: all[all.length - 1]?.area ?? "" }])}
          >
            <Plus aria-hidden="true" />
            Add another size
          </Button>
        ) : null}
        <p className="font-medium" aria-live="polite">
          {summary.tables > 0 ? describeTotals(summary) : "No tables yet"}
        </p>
      </div>
      <p className="text-sm text-text-muted">We create Table 1, Table 2 and so on, each with its own QR code. You can rename a table or change its seats later.</p>
      {error ? (
        <p id={`${uid}-error`} role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
