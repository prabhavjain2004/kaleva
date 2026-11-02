/**
 * How long an order usually takes (issue #78). Each dish may carry "preparation minutes" from the menu, copied onto the order line
 * when it is placed. An order's estimate is the **largest** value among its lines, because the counters work at the same time. When
 * no line has a value there is no estimate, and "0 minutes" is never shown. It is a hint for guests and a yardstick for the kitchen,
 * never a promise.
 */
export function orderEstimateMinutes(lines: readonly { prepMinutes?: number | null }[]): number | null {
  let largest = 0;
  for (const line of lines) {
    const minutes = line.prepMinutes;
    if (typeof minutes === "number" && Number.isFinite(minutes) && minutes > largest) largest = minutes;
  }
  return largest > 0 ? Math.round(largest) : null;
}

const MINUTE_MS = 60_000;

/**
 * What a guest is told about an order that is confirmed or being cooked, counted from when it was confirmed:
 * - `usually`: "Usually ready in about N minutes", N being what is left of the estimate (at least 1);
 * - `almost`: once past the estimate, just "Almost ready", never a negative countdown;
 * - null: nothing to say (no estimate, or the order is not being made yet or is already done).
 */
export type ReadyHint = { kind: "usually"; minutes: number } | { kind: "almost" } | null;

export function readyHint(args: {
  status: string;
  estimateMinutes: number | null;
  confirmedAt: Date | null;
  now: Date;
}): ReadyHint {
  if (args.estimateMinutes === null || args.estimateMinutes <= 0) return null;
  if (args.status !== "confirmed" && args.status !== "in_preparation") return null;
  if (!args.confirmedAt) return null;
  const elapsedMs = Math.max(0, args.now.getTime() - args.confirmedAt.getTime());
  const leftMs = args.estimateMinutes * MINUTE_MS - elapsedMs;
  if (leftMs <= 0) return { kind: "almost" };
  return { kind: "usually", minutes: Math.max(1, Math.ceil(leftMs / MINUTE_MS)) };
}

/** A kitchen ticket is late once the time since it was accepted passes its estimate, and not before. No estimate, never late. */
export function isTicketLate(args: {
  estimateMinutes: number | null;
  acceptedAt: Date | null;
  now: Date;
}): boolean {
  if (args.estimateMinutes === null || args.estimateMinutes <= 0 || !args.acceptedAt) return false;
  return args.now.getTime() - args.acceptedAt.getTime() > args.estimateMinutes * MINUTE_MS;
}
