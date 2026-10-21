import * as React from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { cn } from "@/lib/cn";

/** Empty: one sentence of explanation and one clear action (UX_0.6.8, UX_0.1.3). */
export function EmptyState({
  title,
  body,
  action,
  icon: Icon = Inbox,
  className,
}: {
  title: string;
  body?: string;
  action?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}>
      <Icon className="size-8 text-text-muted" aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      {body ? <p className="max-w-prose text-text-muted">{body}</p> : null}
      {action}
    </div>
  );
}

/** Error: what happened, what to do, a retry action. Never blames the person. */
export function ErrorState({
  title = "This did not load",
  body = "Check your connection and try again.",
  action,
  className,
}: {
  title?: string;
  body?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}
    >
      <AlertTriangle className="size-8 text-danger" aria-hidden="true" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-prose text-text-muted">{body}</p>
      {action}
    </div>
  );
}
