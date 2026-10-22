"use client";

import * as React from "react";
import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";

/** Choose the outlet and the time to preview the menu for (UX_3.4.1). The time is the outlet's local time. */
export function PreviewControls({
  outlets,
  outletId,
  at,
}: {
  outlets: { id: string; name: string }[];
  outletId: string;
  /** `YYYY-MM-DDTHH:MM` in the outlet's time, or empty for now. */
  at: string;
}) {
  const router = useRouter();
  const id = useId();
  const [outlet, setOutlet] = useState(outletId);
  const [time, setTime] = useState(at);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const q = new URLSearchParams();
        q.set("outlet", outlet);
        if (time) q.set("at", time);
        router.push(`/app/menu/preview?${q}`);
      }}
    >
      {outlets.length > 1 ? (
        <Field label="Outlet" htmlFor={`${id}-outlet`}>
          <select
            id={`${id}-outlet`}
            value={outlet}
            onChange={(e) => setOutlet(e.target.value)}
            className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
          >
            {outlets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field
        label="Show the menu as it is at"
        htmlFor={`${id}-at`}
        hint="Leave empty for right now."
      >
        <input
          id={`${id}-at`}
          type="datetime-local"
          value={time}
          onChange={(e) => setTime(e.target.value)}
          className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
        />
      </Field>
      <Button type="submit" variant="outline">
        Update preview
      </Button>
      {time ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setTime("");
            router.push(`/app/menu/preview?outlet=${outlet}`);
          }}
        >
          Back to now
        </Button>
      ) : null}
    </form>
  );
}
