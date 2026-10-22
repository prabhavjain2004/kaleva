import * as React from "react";
import { Lock } from "lucide-react";
import { EmptyState } from "./state-panels";
import { cn } from "@/lib/cn";

/** A page title with an optional description and actions. One h1 per page. */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-wrap items-start justify-between gap-3", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description ? <p className="max-w-prose text-text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * The "you cannot do that" state (UX_1.3.1): what the person cannot do and who can change it.
 * Never a blank page or a raw error code.
 */
export function NoAccess({ area }: { area: string }) {
  return (
    <EmptyState
      icon={Lock}
      title={`You do not have access to ${area}`}
      body="Ask an Admin to update your access level."
    />
  );
}
