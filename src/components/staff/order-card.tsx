"use client";

import * as React from "react";
import { useState } from "react";
import { Ban, Check, ClockAlert, HandPlatter, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DietaryMark, type DietaryKind } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { StatusChip, type StatusState } from "@/components/shared/status-chip";
import { TicketSlip } from "@/components/shared/ticket-slip";
import { cn } from "@/lib/cn";
import { IDLE } from "@/lib/http/action";
import { resolveTicketFlagAction } from "@/app/(staff)/app/(shell)/kitchen/actions";
import type { BoardOrderView } from "@/modules/orders/client";
import {
  PROGRESS_STEPS,
  ageText,
  kitchenStarted,
  minutesSince,
  progressIndex,
  stationWord,
} from "./orders-board-logic";

const COLLAPSED_LINES = 4;

const PROGRESS_FILL = [
  "bg-state-queued",
  "bg-state-accepted",
  "bg-state-preparing",
  "bg-state-ready",
  "bg-state-ready",
] as const;

function chipState(status: string): StatusState {
  return status === "settled" ? "served" : (status as StatusState);
}

function placeLabel(order: BoardOrderView): string {
  return `${order.tableLabel} · ${order.participantName}`;
}

export type OrderCardActions = {
  canConfirm: boolean;
  canServe: boolean;
  /** May cancel an order the kitchen has not started. */
  canCancel: boolean;
  /** May cancel one the kitchen has started, which counts as waste. */
  canVoid: boolean;
};

/**
 * One order on the Orders screen. An order waiting for confirmation shows Confirm, Edit and Decline (UX_5.2.1); an open order
 * shows how far along it is and what staff can still do; a finished one is a quiet summary.
 */
export function OrderCard({
  order,
  now,
  focused,
  busy,
  permissions,
  onFocus,
  onConfirm,
  onDecline,
  onEdit,
  onServe,
  onCancel,
}: {
  order: BoardOrderView;
  now: number;
  focused: boolean;
  busy: boolean;
  permissions: OrderCardActions;
  onFocus: () => void;
  onConfirm: () => void;
  onDecline: () => void;
  onEdit: () => void;
  onServe: () => void;
  onCancel: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const minutes = minutesSince(order.placedAt, now);
  const waiting = order.status === "pending_confirmation";
  const late = waiting && minutes >= order.confirmationTimeoutMinutes;
  const step = progressIndex(order.status);
  const closed = step === null;
  const finished = step === 4;
  const open = !closed && !finished;
  const hidden = expanded ? 0 : Math.max(0, order.lines.length - COLLAPSED_LINES);
  const shown = hidden > 0 ? order.lines.slice(0, COLLAPSED_LINES) : order.lines;
  const mayCancel =
    open && !waiting && (kitchenStarted(order) ? permissions.canVoid : permissions.canCancel);
  const mayServe = order.status === "ready" && permissions.canServe;

  return (
    <div
      onClick={onFocus}
      className={cn(
        "rounded-(--card-radius) transition-shadow",
        waiting && "cursor-pointer",
        focused && waiting && "ring-2 ring-primary ring-offset-2",
        (closed || finished) && "opacity-90",
      )}
    >
      <TicketSlip aria-label={`Order #${order.orderNumber}`}>
        <TicketSlip.Header
          number={String(order.orderNumber).padStart(3, "0")}
          label={placeLabel(order)}
          time={ageText(minutes)}
          trailing={
            <span className="flex flex-wrap items-center justify-end gap-1.5">
              {order.tokenNumber ? (
                <span className="rounded-(--chip-radius) border border-border-strong px-2 py-0.5 font-mono text-xs font-semibold">
                  Token {order.tokenNumber}
                </span>
              ) : null}
              {late ? (
                <span className="inline-flex items-center gap-1 rounded-(--chip-radius) border border-state-late px-2 py-0.5 text-xs font-semibold text-state-late">
                  <ClockAlert className="size-3" aria-hidden="true" />
                  <span>Late</span>
                </span>
              ) : null}
              {order.backInKitchen ? (
                <span className="inline-flex items-center rounded-(--chip-radius) border border-state-late px-2 py-0.5 text-xs font-semibold text-state-late">
                  Back in the kitchen
                </span>
              ) : !waiting ? (
                <StatusChip state={chipState(order.status)} className="py-0.5 text-xs" />
              ) : null}
            </span>
          }
        />

        {!closed ? (
          <div className="px-4 pb-3" aria-label={`Progress: ${PROGRESS_STEPS[step]}`} role="img">
            <div className="flex gap-1" aria-hidden="true">
              {PROGRESS_STEPS.map((name, i) => (
                <span
                  key={name}
                  className={cn(
                    "h-1.5 flex-1 rounded-full bg-surface-sunken",
                    i <= step && PROGRESS_FILL[step],
                  )}
                />
              ))}
            </div>
            <p className="mt-1.5 text-xs text-text-muted">
              {PROGRESS_STEPS[step]}
              {step < 4 ? ` · step ${step + 1} of ${PROGRESS_STEPS.length}` : ""}
            </p>
          </div>
        ) : order.rejectedReason ? (
          <p className="px-4 pb-3 text-sm text-text-muted">{order.rejectedReason}</p>
        ) : null}

        <TicketSlip.Body>
          <ul className="flex flex-col gap-2">
            {shown.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-2 text-sm">
                <div className="flex items-start gap-1.5">
                  <DietaryMark
                    kind={(line.dietaryMark as DietaryKind) || "veg"}
                    className="mt-0.5"
                  />
                  <div>
                    <span className="font-medium">
                      {line.quantity} × {line.itemName}
                    </span>
                    {line.variantName !== "Regular" ? (
                      <span className="text-text-muted"> ({line.variantName})</span>
                    ) : null}
                    {line.modifiers.length > 0 ? (
                      <span className="block text-xs text-text-muted">
                        {line.modifiers.map((m) => m.name).join(", ")}
                      </span>
                    ) : null}
                    {line.note ? (
                      <span className="block text-xs font-medium text-warning">
                        &ldquo;{line.note}&rdquo;
                      </span>
                    ) : null}
                  </div>
                </div>
                <MoneyText paise={line.lineAmountPaise} trimZeroDecimals className="shrink-0" />
              </li>
            ))}
          </ul>
          {hidden > 0 || (expanded && order.lines.length > COLLAPSED_LINES) ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((v) => !v);
              }}
              className="self-start text-sm font-medium text-primary hover:underline"
            >
              {expanded ? "Show fewer" : `Show ${hidden} more`}
            </button>
          ) : null}
          {order.delayReason && open && !waiting ? (
            <p className="text-sm font-medium text-warning">Running late: {order.delayReason}</p>
          ) : null}
          {order.cannotMake.map((c) => (
            <p key={c.flagId} className="flex flex-wrap items-center gap-2 text-sm font-semibold text-state-late">
              <span>
                Needs a decision: the kitchen cannot make {c.itemName} ({c.reason})
              </span>
              {permissions.canConfirm ? (
                <button
                  type="button"
                  onClick={() => {
                    const fd = new FormData();
                    fd.set("flagId", c.flagId);
                    void resolveTicketFlagAction(IDLE, fd);
                  }}
                  className="min-h-11 px-2 text-xs font-normal underline underline-offset-2"
                >
                  Decided
                </button>
              ) : null}
            </p>
          ))}
          {order.stations.length > 1 && open && !waiting ? (
            <ul className="flex flex-wrap gap-1.5 pt-1" aria-label="Counters">
              {order.stations.map((s, i) => (
                <li
                  key={`${s.name}-${i}`}
                  className="rounded-(--chip-radius) border border-border bg-surface-sunken px-2 py-0.5 text-xs text-text-muted"
                >
                  {s.name} · {stationWord(s.status)}
                </li>
              ))}
            </ul>
          ) : null}
        </TicketSlip.Body>

        <TicketSlip.Footer>
          <span className="text-sm text-text-muted">Total</span>
          <MoneyText paise={order.totalPaise} trimZeroDecimals className="text-lg font-semibold" />
        </TicketSlip.Footer>

        {/* Only people who may act are offered the actions (UX_1.2.2). */}
        {waiting && permissions.canConfirm ? (
          // An order with a dish since deleted from the menu cannot be re-priced, so it can only be confirmed or declined.
          <div className="flex items-center gap-2 border-t border-border bg-surface-sunken/40 p-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onDecline();
              }}
              className="text-text-muted hover:text-state-late"
            >
              Decline
            </Button>
            {order.lines.every((l) => l.itemId && l.variantId) ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit();
                }}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                <span>Edit</span>
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onConfirm();
              }}
              disabled={busy}
              className="ml-auto font-semibold"
            >
              <Check className="size-4" aria-hidden="true" />
              <span>Confirm order</span>
            </Button>
          </div>
        ) : mayServe || mayCancel ? (
          <div className="flex items-center gap-2 border-t border-border bg-surface-sunken/40 p-3">
            {mayCancel ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onCancel();
                }}
                className="text-text-muted hover:text-state-late"
              >
                <Ban className="size-3.5" aria-hidden="true" />
                <span>Cancel order</span>
              </Button>
            ) : null}
            {mayServe ? (
              <Button
                type="button"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onServe();
                }}
                disabled={busy}
                className="ml-auto font-semibold"
              >
                <HandPlatter className="size-4" aria-hidden="true" />
                <span>Mark served</span>
              </Button>
            ) : null}
          </div>
        ) : null}
      </TicketSlip>
    </div>
  );
}
