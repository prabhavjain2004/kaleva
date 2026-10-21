"use client";

import * as React from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";

/** Plus and minus with 48px targets (UX_0.6.6). At the minimum, minus becomes a remove action when `removable`. */
export function QtyStepper({
  value,
  onChange,
  min = 0,
  max = 99,
  removable = false,
  itemName,
  className,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  /** Show a bin instead of minus when the next step would remove the item. */
  removable?: boolean;
  /** Used in the accessible names: "Decrease quantity of Masala dosa". */
  itemName?: string;
  className?: string;
}) {
  const of = itemName ? ` of ${itemName}` : "";
  const atMin = value <= min;
  const button =
    "inline-flex size-12 items-center justify-center rounded-(--button-radius) text-text hover:bg-surface-sunken disabled:opacity-40";
  return (
    <div
      role="group"
      aria-label={`Quantity${of}`}
      className={cn(
        "inline-flex items-center rounded-(--button-radius) border border-border-strong bg-surface",
        className,
      )}
    >
      <button
        type="button"
        className={button}
        aria-label={
          removable && value <= min + 1
            ? `Remove${itemName ? ` ${itemName}` : ""}`
            : `Decrease quantity${of}`
        }
        disabled={atMin}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        {removable && value <= min + 1 ? (
          <Trash2 className="size-5" aria-hidden="true" />
        ) : (
          <Minus className="size-5" aria-hidden="true" />
        )}
      </button>
      <output
        aria-live="polite"
        className="min-w-8 text-center font-mono text-base font-medium tabular"
      >
        {value}
      </output>
      <button
        type="button"
        className={button}
        aria-label={`Increase quantity${of}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
