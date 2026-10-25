"use client";

import * as React from "react";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { TicketSlip } from "@/components/shared/ticket-slip";

/**
 * The hero's one animated moment (UX_4.2.2): a phone scans a table code, an order is placed and a ticket slip prints into a
 * kitchen rail. It plays once, has a replay button, and shows the finished picture when the person prefers reduced motion.
 * The sample dishes are made up.
 */
export function HeroDemo() {
  const [run, setRun] = useState(0);
  return (
    <figure
      className="flex flex-col gap-3"
      aria-label="A guest scans a table code, orders, and a ticket prints in the kitchen"
    >
      <div
        key={run}
        className="demo-run grid items-start gap-4 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]"
      >
        <div
          className="relative mx-auto w-full max-w-52 rounded-[1.75rem] border-4 border-border-strong bg-surface p-2 shadow-float"
          aria-hidden="true"
        >
          <div className="relative flex min-h-72 flex-col gap-2 overflow-hidden rounded-[1.25rem] bg-bg p-3">
            <p className="text-sm text-text-muted">Table 7</p>
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-2 shadow-sm">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <DietaryMark kind="veg" className="size-4" />
                Paneer Tikka
              </span>
              <span className="font-mono text-sm">2</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface p-2 shadow-sm">
              <span className="flex items-center gap-1.5 text-sm font-medium">
                <DietaryMark kind="veg" className="size-4" />
                Butter Naan
              </span>
              <span className="font-mono text-sm">4</span>
            </div>
            <div className="demo-button mt-auto rounded-full bg-primary px-3 py-2.5 text-center text-sm font-medium text-on-primary shadow-float">
              Place order
            </div>
            <div className="demo-scan-line pointer-events-none absolute inset-x-3 top-3 h-1 rounded-full bg-accent" />
          </div>
        </div>
        <div className="relative min-h-72 overflow-hidden rounded-2xl border border-border bg-surface-sunken p-3">
          <p className="mb-2 text-sm text-text-muted" aria-hidden="true">
            Kitchen
          </p>
          <div className="demo-slip">
            <TicketSlip className="max-w-xs">
              <TicketSlip.Header number="042" label="Table 7" time="7:42 pm" />
              <TicketSlip.Body>
                <p className="font-mono text-base">2 × Paneer Tikka</p>
                <p className="font-mono text-base">4 × Butter Naan</p>
              </TicketSlip.Body>
            </TicketSlip>
          </div>
        </div>
      </div>
      <figcaption className="flex items-center justify-between gap-3 text-sm text-text-muted">
        <span>Sample order. It plays once.</span>
        <Button variant="ghost" size="sm" shape="pill" onClick={() => setRun((n) => n + 1)}>
          <RotateCcw aria-hidden="true" />
          Replay
        </Button>
      </figcaption>
    </figure>
  );
}
