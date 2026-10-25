import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * The accent header the guest screens open with (the table menu uses the same look): the accent as a soft surface, rounded at the
 * bottom. On Kaleva's own pages the accent is the teal default. `overlap` leaves room at the bottom for a card or a tab control
 * that sits half over the header.
 */
export function PublicHero({
  children,
  overlap = false,
  className,
}: {
  children: React.ReactNode;
  overlap?: boolean;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "hero-accent rounded-b-[28px] px-5 pt-4 text-restaurant-on-accent",
        overlap ? "pb-14" : "pb-8",
        className,
      )}
    >
      <div className="relative">{children}</div>
    </header>
  );
}

/** A small centred message page (a dead link, a missing restaurant, a bill already paid): an icon in a soft disc, a heading, a line, an action. */
export function StatusPage({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <main
      id="content"
      className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-4 text-center"
    >
      {Icon ? (
        <span className="flex size-16 items-center justify-center rounded-full bg-primary-soft text-primary">
          <Icon className="size-7" aria-hidden="true" />
        </span>
      ) : null}
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children ? <div className="text-text-muted">{children}</div> : null}
      {action}
    </main>
  );
}
