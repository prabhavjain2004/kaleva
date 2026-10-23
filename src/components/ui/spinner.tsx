import * as React from "react";
import { cn } from "@/lib/cn";

const SIZES = { sm: "size-4", md: "size-6", lg: "size-10" } as const;

/**
 * A thin ring with one moving arc. Colours come from tokens. It is a status for screen readers, and with reduced motion it
 * stops turning but stays visible, so "Loading" is still clear (UX_0.6.4).
 */
export function Spinner({
  size = "md",
  label = "Loading",
  className,
}: {
  size?: keyof typeof SIZES;
  /** Read out by screen readers. Use "" when the words next to the spinner already say it. */
  label?: string;
  className?: string;
}) {
  return (
    <span role={label ? "status" : undefined} className={cn("inline-flex", className)}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn("animate-spin", SIZES[size])}>
        <circle cx="12" cy="12" r="9" stroke="var(--color-border)" strokeWidth="2.5" />
        <path d="M12 3a9 9 0 0 1 9 9" stroke="var(--color-primary)" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}
