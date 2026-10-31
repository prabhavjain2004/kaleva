import type { BoardOrderView } from "@/modules/orders/client";

/** The tabs on the Orders screen, in the order staff work through an order's life. */
export const BOARD_TABS = ["active", "waiting", "kitchen", "ready", "done", "closed"] as const;
export type BoardTab = (typeof BOARD_TABS)[number];

export const BOARD_TAB_LABEL: Record<BoardTab, string> = {
  active: "Open",
  waiting: "Waiting",
  kitchen: "In the kitchen",
  ready: "Ready to serve",
  done: "Served",
  closed: "Cancelled",
};

export type ServiceFilter = "all" | "table" | "walk_up" | "takeaway";

export const SERVICE_FILTER_LABEL: Record<ServiceFilter, string> = {
  all: "All",
  table: "Dine-in",
  walk_up: "Walk-up",
  takeaway: "Takeaway",
};

/** Which single stage an order is in. Served and settled both read "Served"; declined and cancelled both read "Cancelled". */
export function stageOf(status: string): Exclude<BoardTab, "active"> {
  switch (status) {
    case "pending_confirmation":
      return "waiting";
    case "confirmed":
    case "in_preparation":
      return "kitchen";
    case "ready":
      return "ready";
    case "served":
    case "settled":
      return "done";
    default:
      return "closed";
  }
}

export function isOpen(status: string): boolean {
  const stage = stageOf(status);
  return stage === "waiting" || stage === "kitchen" || stage === "ready";
}

export function inTab(order: Pick<BoardOrderView, "status">, tab: BoardTab): boolean {
  return tab === "active" ? isOpen(order.status) : stageOf(order.status) === tab;
}

export function countByTab(orders: Pick<BoardOrderView, "status">[]): Record<BoardTab, number> {
  const counts: Record<BoardTab, number> = {
    active: 0,
    waiting: 0,
    kitchen: 0,
    ready: 0,
    done: 0,
    closed: 0,
  };
  for (const o of orders) {
    counts[stageOf(o.status)] += 1;
    if (isOpen(o.status)) counts.active += 1;
  }
  return counts;
}

/** What guests have ordered so far today: cancelled and declined orders never count. */
export function orderValuePaise(orders: Pick<BoardOrderView, "status" | "totalPaise">[]): number {
  return orders.reduce((sum, o) => (stageOf(o.status) === "closed" ? sum : sum + o.totalPaise), 0);
}

/** "#42", "42" and "042" all find order 42. Table, guest, token and dish names are searched as plain text. */
export function matchesQuery(order: BoardOrderView, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/^#/, "");
  if (/^\d+$/.test(digits)) {
    const n = Number(digits);
    if (order.orderNumber === n || order.tokenNumber === n) return true;
  }
  const haystack = [order.tableLabel, order.participantName, ...order.lines.map((l) => l.itemName)]
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

export function matchesService(
  order: Pick<BoardOrderView, "kind">,
  service: ServiceFilter,
): boolean {
  return service === "all" || order.kind === service;
}

export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
}

/** "Just now", "12 min ago", "1 h 5 min ago". */
export function ageText(minutes: number): string {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h ago` : `${h} h ${m} min ago`;
}

/** Steps an order moves through once it is confirmed, for the progress bar. */
export const PROGRESS_STEPS = ["Waiting", "Confirmed", "Cooking", "Ready", "Served"] as const;

/** Index into PROGRESS_STEPS, or null for an order that was declined or cancelled. */
export function progressIndex(status: string): number | null {
  switch (status) {
    case "pending_confirmation":
      return 0;
    case "confirmed":
      return 1;
    case "in_preparation":
      return 2;
    case "ready":
      return 3;
    case "served":
    case "settled":
      return 4;
    default:
      return null;
  }
}

/** True once the kitchen has begun cooking any part of the order: cancelling it then counts as waste and needs void rights. */
export function kitchenStarted(order: Pick<BoardOrderView, "stations">): boolean {
  return order.stations.some((s) => s.status === "preparing" || s.status === "ready");
}

const STATION_WORD: Record<string, string> = {
  queued: "Queued",
  accepted: "Queued",
  preparing: "Cooking",
  ready: "Ready",
  served: "Served",
  cancelled: "Cancelled",
};

export function stationWord(status: string): string {
  return STATION_WORD[status] ?? "In progress";
}
