import * as React from "react";
import { cn } from "@/lib/cn";

/** Inputs are 16px so phones do not zoom in on focus (UX_0.6.3). */
export function Input({ className, type = "text", ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      spellCheck={type === "email" || type === "password" ? false : undefined}
      autoCapitalize={type === "email" ? "none" : undefined}
      data-slot="input"
      className={cn(
        "h-(--input-height) w-full min-w-0 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text placeholder:text-text-muted/70 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger",
        className,
      )}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "min-h-24 w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 py-2 text-base text-text placeholder:text-text-muted/70 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger",
        className,
      )}
      {...props}
    />
  );
}
