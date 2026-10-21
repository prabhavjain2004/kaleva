import * as React from "react";
import {
  Bell,
  Check,
  CheckCheck,
  ClockAlert,
  CookingPot,
  Hourglass,
  Utensils,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Status presentation (UX_0.6.7): every state shows an icon, a word and a colour together.
 * `state` uses the code names; the words are what people read.
 */
export const STATUS_PRESENTATION = {
  pending_confirmation: { label: "Waiting", icon: Hourglass, tone: "queued" },
  confirmed: { label: "Confirmed", icon: Check, tone: "accepted" },
  in_preparation: { label: "In the kitchen", icon: CookingPot, tone: "preparing" },
  ready: { label: "Ready", icon: Bell, tone: "ready" },
  served: { label: "Served", icon: Utensils, tone: "served" },
  cancelled: { label: "Cancelled", icon: X, tone: "late" },
  rejected: { label: "Declined", icon: X, tone: "late" },
  late: { label: "Late", icon: ClockAlert, tone: "late" },
  paid: { label: "Paid", icon: CheckCheck, tone: "ready" },
} as const satisfies Record<string, { label: string; icon: LucideIcon; tone: string }>;

export type StatusState = keyof typeof STATUS_PRESENTATION;

const toneClass = {
  queued: "border-state-queued text-state-queued",
  accepted: "border-state-accepted text-state-accepted",
  preparing: "border-state-preparing text-state-preparing",
  ready: "border-state-ready text-state-ready",
  late: "border-state-late text-state-late",
  served: "border-border-strong text-text-muted",
} as const;

export function StatusChip({
  state,
  label,
  className,
}: {
  state: StatusState;
  /** Override the words, for example the customer wording on tracking screens (UX_4.8.1). */
  label?: string;
  className?: string;
}) {
  const p = STATUS_PRESENTATION[state];
  const Icon = p.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-(--chip-radius) border bg-surface px-2.5 py-1 text-sm font-medium",
        toneClass[p.tone],
        className,
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span>{label ?? p.label}</span>
    </span>
  );
}
