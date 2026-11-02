"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { StatusChip, type StatusState } from "@/components/shared/status-chip";
import { TicketSlip } from "@/components/shared/ticket-slip";
import { formatInZone } from "@/lib/time";
import { useT } from "@/components/public/locale-context";
import type { MessageKey } from "@/lib/i18n";
import {
  counterStatusWord,
  customerStatusWord,
  readyHint,
  STAFF_ORDER_NAME,
  type OrderView,
  type SessionTracking,
} from "@/modules/orders/client";

/** Internal status to the shared chip look. `settled` reads as served. */
const CHIP: Record<string, StatusState> = {
  pending_confirmation: "pending_confirmation",
  confirmed: "confirmed",
  in_preparation: "in_preparation",
  ready: "ready",
  served: "served",
  settled: "served",
  rejected: "rejected",
  cancelled: "cancelled",
};

export const orderNumberText = (n: number) => String(n).padStart(3, "0");

/** The status word in the guest's language, falling back to the English word. */
function statusLabel(t: (key: MessageKey) => string, status: string): string {
  const known = status in CHIP;
  return known ? t(`order.status.${status}` as MessageKey) : customerStatusWord(status);
}

/** A single order as a ticket slip (UX_4.8.2): number, time, status in words, the dishes, the total. */
export function OrderSlip({
  order,
  timezone,
  tableLabel,
  nowMs,
}: {
  order: OrderView;
  timezone: string;
  tableLabel?: string;
  /** The time of the last refresh. With it, an order being made says about how long is left (issue #78). */
  nowMs?: number;
}) {
  const t = useT();
  // "Usually ready in about N minutes", counted from when the restaurant confirmed it. Past the estimate it just says Almost ready.
  const hint =
    nowMs === undefined
      ? null
      : readyHint({
          status: order.status,
          estimateMinutes: order.estimateMinutes,
          confirmedAt: order.confirmedAt ? new Date(order.confirmedAt) : null,
          now: new Date(nowMs),
        });
  // The kitchen said it is running late (issue #79): that replaces the estimate, which is no longer true.
  const runningLate = order.delayed && (order.status === "confirmed" || order.status === "in_preparation");
  const time = formatInZone(new Date(order.placedAt), timezone, {
    hour: "numeric",
    minute: "2-digit",
  });
  // A counter order is known by its small token, and has only two steps for the guest: being made, then ready.
  const token = order.tokenNumber;
  return (
    <TicketSlip aria-label={token !== null ? `Token ${token}` : `Order ${orderNumberText(order.orderNumber)}`}>
      <TicketSlip.Header
        number={token !== null ? String(token) : orderNumberText(order.orderNumber)}
        label={
          order.placedBy.mine
            ? (tableLabel ?? "Your order")
            : order.placedBy.name === STAFF_ORDER_NAME
              ? "Added by the restaurant"
              : `${order.placedBy.name}'s order`
        }
        time={time}
        trailing={
          <StatusChip
            state={CHIP[order.status] ?? "confirmed"}
            label={token !== null ? counterStatusWord(order.status) : statusLabel(t, order.status)}
          />
        }
      />
      <TicketSlip.Body>
        {order.status === "rejected" && order.rejectedReason ? (
          <p className="text-base">The restaurant said: {order.rejectedReason}</p>
        ) : null}
        {runningLate || hint ? (
          <p role="status" className="text-base text-text-muted">
            {runningLate
              ? t("order.runningLate")
              : hint?.kind === "usually"
                ? t("order.usuallyReady", { minutes: hint.minutes })
                : t("order.almostReady")}
          </p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {order.lines.map((l, i) => (
            <li key={i} className="flex items-start justify-between gap-3">
              <span className="flex items-start gap-1.5">
                <DietaryMark kind={l.dietaryMark} className="mt-0.5" />
                <span>
                  <span className="font-medium">
                    {l.quantity} × {l.itemName}
                  </span>
                  {l.variantName !== "Regular" ? (
                    <span className="text-text-muted"> ({l.variantName})</span>
                  ) : null}
                  {l.modifiers.length > 0 ? (
                    <span className="block text-sm text-text-muted">
                      {l.modifiers.map((m) => m.name).join(", ")}
                    </span>
                  ) : null}
                  {l.note ? (
                    <span className="block text-sm text-text-muted">Note: {l.note}</span>
                  ) : null}
                </span>
              </span>
              <MoneyText paise={l.lineAmountPaise} trimZeroDecimals className="shrink-0" />
            </li>
          ))}
        </ul>
      </TicketSlip.Body>
      <TicketSlip.Footer>
        <span className="text-text-muted">
          {order.pricesIncludeTax ? "Taxes included" : "Taxes added at billing"}
        </span>
        <MoneyText paise={order.totalPaise} trimZeroDecimals className="text-lg font-medium" />
      </TicketSlip.Footer>
    </TicketSlip>
  );
}

/**
 * Every order at the table, newest first (UX_4.8.2). Other people's orders carry their name. The action row stays at the bottom.
 */
export function OrdersView({
  tracking,
  nowMs,
  timezone,
  tableLabel,
  onAddMore,
  canOrder,
  allowAddMore = true,
  actions,
}: {
  /** False at the counter, where a guest collects an order before placing the next one. */
  allowAddMore?: boolean;
  tracking: SessionTracking | null;
  /** The time of the last refresh, so waiting times are worked out from data and not from the clock during render. */
  nowMs: number;
  timezone: string;
  tableLabel: string;
  onAddMore: () => void;
  canOrder: boolean;
  /** Extra buttons for the action row, such as calling the waiter. */
  actions?: React.ReactNode;
}) {
  if (tracking === null) {
    return (
      <p role="status" className="px-4 py-10 text-center text-text-muted">
        Loading your orders
      </p>
    );
  }
  if (tracking.orders.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
        <h2 className="text-xl font-semibold">No orders yet</h2>
        <p className="max-w-prose text-text-muted">
          When you place an order it shows up here, and you can follow it from the kitchen to your
          table.
        </p>
        {canOrder ? <Button onClick={onAddMore}>Browse the menu</Button> : null}
      </div>
    );
  }
  const waiting = tracking.orders.some(
    (o) =>
      o.status === "pending_confirmation" && nowMs - new Date(o.placedAt).getTime() > 10 * 60_000,
  );
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      {waiting ? (
        <p role="status" className="rounded-(--card-radius) border border-warning p-3">
          This is taking longer than usual. We have let the team know.
        </p>
      ) : null}
      <ol className="flex flex-col gap-4">
        {tracking.orders.map((o) => (
          <li key={o.id}>
            <OrderSlip order={o} timezone={timezone} tableLabel={tableLabel} />
          </li>
        ))}
      </ol>
      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-border bg-bg py-3 pb-safe">
        {canOrder && allowAddMore ? (
          <Button
            onClick={onAddMore}
            className="bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
          >
            <Plus aria-hidden="true" />
            Add more items
          </Button>
        ) : null}
        {actions}
      </div>
    </div>
  );
}
