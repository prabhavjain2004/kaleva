import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * Large tappable answer cards for a question with a few options (UX_2.1.1). They are real radio buttons, so they work
 * with a keyboard and a screen reader and submit with the form. The most likely answer is pre-selected by the caller.
 */
export function ChoiceCards({
  name,
  legend,
  options,
  defaultValue,
  columns = 1,
  className,
  onValueChange,
}: {
  name: string;
  legend: string;
  options: ReadonlyArray<{ value: string; label: string; description?: string }>;
  defaultValue?: string | null | undefined;
  columns?: 1 | 2 | 3;
  className?: string;
  /** Called with the chosen value. Only usable from a client component. */
  onValueChange?: (value: string) => void;
}) {
  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div
        className={cn(
          "grid gap-2",
          columns === 2 && "sm:grid-cols-2",
          columns === 3 && "sm:grid-cols-3",
        )}
      >
        {options.map((o) => (
          <label key={o.value} className="relative block cursor-pointer">
            <input
              type="radio"
              name={name}
              value={o.value}
              defaultChecked={o.value === defaultValue}
              onChange={onValueChange ? () => onValueChange(o.value) : undefined}
              className="peer sr-only"
            />
            <span className="flex min-h-14 flex-col justify-center gap-0.5 rounded-(--card-radius) border border-border-strong bg-surface px-4 py-3 transition-colors peer-checked:border-primary peer-checked:bg-primary-soft peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus">
              <span className="text-base font-medium">{o.label}</span>
              {o.description ? (
                <span className="text-sm text-text-muted">{o.description}</span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
