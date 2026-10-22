"use client";

import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { ActionForm } from "@/components/shared/action-form";
import type { ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Whether menu prices include tax (UX_2.2.3). Two choices, a live example under them, and a warning on change that says
 * the prices themselves do not change. Admins only; everyone else sees the current choice.
 */
export function TaxModeForm({
  action,
  branchId,
  includesTax,
  canEdit,
}: {
  action: Action;
  branchId: string;
  includesTax: boolean;
  canEdit: boolean;
}) {
  const [value, setValue] = useState<"include" | "exclude">(includesTax ? "include" : "exclude");
  const changed = (value === "include") !== includesTax;
  const options = [
    {
      value: "exclude",
      label: "Menu prices exclude tax",
      note: "Tax is added at billing. A Rs 100 item shows as Rs 100 and tax is added at billing.",
    },
    {
      value: "include",
      label: "Menu prices include tax",
      note: "A Rs 100 item shows as Rs 100 including tax.",
    },
  ] as const;
  return (
    <ActionForm action={action} hideSubmit={!canEdit} submit="Save tax setting">
      <input type="hidden" name="branchId" value={branchId} />
      <fieldset className="flex flex-col gap-2" disabled={!canEdit}>
        <legend className="mb-1 text-sm font-medium">How are your menu prices set?</legend>
        {options.map((o) => (
          <label key={o.value} className="relative block cursor-pointer">
            <input
              type="radio"
              name="pricesIncludeTax"
              value={o.value}
              checked={value === o.value}
              onChange={() => setValue(o.value)}
              className="peer sr-only"
            />
            <span className="flex min-h-14 flex-col justify-center gap-0.5 rounded-(--card-radius) border border-border-strong bg-surface px-4 py-3 peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-60">
              <span className="text-base font-medium">{o.label}</span>
              <span className="text-sm text-text-muted">{o.note}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {!canEdit ? <p className="text-sm text-text-muted">Only Admins can change this.</p> : null}
      {changed ? (
        <Alert tone="warning">
          Your menu prices will not change. The same prices will be read as{" "}
          {value === "include" ? "including tax" : "excluding tax"}. This affects new orders only.
        </Alert>
      ) : null}
    </ActionForm>
  );
}
