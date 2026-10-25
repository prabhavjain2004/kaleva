import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * The Kaleva mark: a small order ticket with the notched top edge from the ticket-slip motif,
 * next to the wordmark. The notch is drawn with a path so it follows the text colour.
 * `onAccent` is for the accent header (`PublicHero`): the mark and word use the colour that sits on the accent.
 */
export function Logo({
  className,
  showWord = true,
  onAccent = false,
}: {
  className?: string;
  showWord?: boolean;
  onAccent?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 font-semibold",
        onAccent ? "text-restaurant-on-accent" : "text-text",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className={cn("size-7", onAccent ? "text-restaurant-on-accent" : "text-primary")}
        aria-hidden="true"
        fill="currentColor"
      >
        <path d="M4 3.5 6 5.5 8 3.5 10 5.5 12 3.5 14 5.5 16 3.5 18 5.5 20 3.5V20.5H4z" />
        <rect
          x="7"
          y="10"
          width="10"
          height="1.8"
          rx="0.9"
          fill={onAccent ? "var(--color-restaurant-accent)" : "var(--color-surface)"}
        />
        <rect
          x="7"
          y="14"
          width="6.5"
          height="1.8"
          rx="0.9"
          fill={onAccent ? "var(--color-restaurant-accent)" : "var(--color-surface)"}
        />
      </svg>
      {showWord ? (
        <span translate="no" className="text-xl">
          Kaleva
        </span>
      ) : (
        <span className="sr-only">Kaleva</span>
      )}
    </span>
  );
}
