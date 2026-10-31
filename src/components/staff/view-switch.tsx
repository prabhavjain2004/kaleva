"use client";

import { useActionState } from "react";
import { Building2, Store } from "lucide-react";
import { setViewAction } from "@/app/(staff)/app/actions";
import { cn } from "@/lib/cn";
import { IDLE } from "@/lib/http/action";

/**
 * Switches between the business view (every outlet at once, charts, no floor work) and one outlet's floor. Shown only to
 * people who hold the stakeholder overview. The server checks the choice again on every use, so this carries no authority.
 */
export function ViewSwitch({ mode, compact = false }: { mode: "business" | "outlet"; compact?: boolean }) {
  const [, action, pending] = useActionState(setViewAction, IDLE);
  const options = [
    { value: "business", label: "Business", icon: Building2 },
    { value: "outlet", label: "Outlet", icon: Store },
  ] as const;
  return (
    <form action={action}>
      <div
        role="group"
        aria-label="View"
        className="grid grid-cols-2 gap-1 rounded-(--button-radius) border border-border bg-surface-sunken p-1"
      >
        {options.map(({ value, label, icon: Icon }) => {
          const on = mode === value;
          return (
            <button
              key={value}
              type="submit"
              name="view"
              value={value}
              aria-pressed={on}
              disabled={pending}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-(--radius-control) px-2 text-sm font-medium transition-colors duration-(--duration-fast) disabled:opacity-60",
                compact ? "min-h-9" : "min-h-10",
                on ? "bg-surface text-primary shadow-float" : "text-text-muted hover:text-text",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
    </form>
  );
}
