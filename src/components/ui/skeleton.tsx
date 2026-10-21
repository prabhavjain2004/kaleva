import * as React from "react";
import { cn } from "@/lib/cn";

/** Skeletons match the final layout so nothing jumps (UX_0.6.8). Give them the final size. */
export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-skeleton rounded-(--radius-control) bg-surface-sunken", className)}
      {...props}
    />
  );
}
