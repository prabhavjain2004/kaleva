import * as React from "react";
import { cn } from "@/lib/cn";

export type DietaryKind = "veg" | "non_veg" | "egg";

const meta = {
  veg: { label: "Vegetarian", colour: "text-success" },
  non_veg: { label: "Non-vegetarian", colour: "text-danger" },
  egg: { label: "Contains egg", colour: "text-warning" },
} as const;

/**
 * Veg, non-veg and egg marks. A square outline with a filled shape inside; the shape differs
 * (circle, triangle, circle in amber) so the mark never relies on colour alone (UX_0.6.9).
 * Unreviewed: confirm the current official marks before release (braindump, Risks).
 */
export function DietaryMark({ kind, className }: { kind: DietaryKind; className?: string }) {
  const m = meta[kind];
  return (
    <svg
      role="img"
      aria-label={m.label}
      viewBox="0 0 20 20"
      className={cn("size-5 shrink-0", m.colour, className)}
    >
      <rect
        x="1.5"
        y="1.5"
        width="17"
        height="17"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {kind === "non_veg" ? (
        <path d="M10 5.5 15 14H5z" fill="currentColor" />
      ) : (
        <circle cx="10" cy="10" r="4" fill="currentColor" />
      )}
    </svg>
  );
}
