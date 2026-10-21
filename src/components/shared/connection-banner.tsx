import * as React from "react";
import { RefreshCw, WifiOff } from "lucide-react";
import { cn } from "@/lib/cn";

export type ConnectionState = "online" | "reconnecting" | "offline";

/**
 * Shows reconnecting and offline states at the top of every live screen (UX_0.6.8, UX_5.5).
 * Renders nothing while online. Announced politely to screen readers.
 */
export function ConnectionBanner({
  state,
  onRetry,
  className,
}: {
  state: ConnectionState;
  onRetry?: () => void;
  className?: string;
}) {
  if (state === "online") return <div role="status" aria-live="polite" className="sr-only-live" />;
  const offline = state === "offline";
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center justify-between gap-3 border-b px-4 py-2 text-sm",
        offline ? "border-danger bg-surface text-danger" : "border-warning bg-surface text-warning",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        {offline ? (
          <WifiOff className="size-4" aria-hidden="true" />
        ) : (
          <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
        )}
        {offline
          ? "You are offline. Changes will show when you reconnect."
          : "Reconnecting. Showing the last update."}
      </span>
      {offline && onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 px-2 font-medium underline underline-offset-4"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
