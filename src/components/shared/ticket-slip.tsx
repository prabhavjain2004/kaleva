import * as React from "react";
import { cn } from "@/lib/cn";

/**
 * The ticket slip (UX_0.1.2): the product's one visual signature. A narrow card with a notched
 * top edge, a monospace order number and a timestamp. Used for order cards, the "order sent"
 * screen, the landing hero and receipts. Not for ordinary content, settings or forms.
 *
 * Compound parts keep the call sites readable and avoid boolean-prop sprawl:
 *   <TicketSlip><TicketSlip.Header number="042" time={...} /> <TicketSlip.Body>...</TicketSlip.Body></TicketSlip>
 */
function TicketSlipRoot({ className, children, ...props }: React.ComponentProps<"article">) {
  return (
    <div className="ticket-slip-frame">
      <article className={cn("ticket-slip flex flex-col text-text", className)} {...props}>
        <div className="h-(--ticket-notch) shrink-0" aria-hidden="true" />
        {children}
      </article>
    </div>
  );
}

function Header({
  number,
  label = "Order",
  time,
  trailing,
  className,
}: {
  number: string;
  label?: string;
  /** Pre-formatted time text such as "7:42 pm". */
  time?: string;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex items-start justify-between gap-3 px-4 pt-2 pb-3", className)}>
      <div className="flex flex-col">
        <span className="text-sm text-text-muted">{label}</span>
        <span className="font-mono text-2xl font-medium tabular">#{number}</span>
      </div>
      <div className="flex flex-col items-end gap-1">
        {time ? <time className="font-mono text-sm text-text-muted tabular">{time}</time> : null}
        {trailing}
      </div>
    </header>
  );
}

function Body({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex flex-col gap-2 border-t border-dashed border-border-strong px-4 py-3",
        className,
      )}
      {...props}
    />
  );
}

function Footer({ className, ...props }: React.ComponentProps<"footer">) {
  return (
    <footer
      className={cn(
        "flex items-center justify-between gap-3 border-t border-dashed border-border-strong px-4 py-3",
        className,
      )}
      {...props}
    />
  );
}

export const TicketSlip = Object.assign(TicketSlipRoot, { Header, Body, Footer });
