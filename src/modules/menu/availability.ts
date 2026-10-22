import { businessDate } from "@/lib/time";

/**
 * Sold-out switches and the optional daily reset (Tech_3.2.2). A switch is `available = false` with the
 * time it was flipped. When the outlet resets daily, a switch from an earlier business day no longer
 * counts: everything is back on at the start of the next business day without a background job having
 * to run. The business day follows the outlet's cut-off (Tech_0.7.6).
 */
export function stillAvailable(
  available: boolean,
  soldOutAt: Date | null,
  reset: { daily: boolean; now: Date; timezone: string; cutoff: string },
): boolean {
  if (available) return true;
  if (!reset.daily || soldOutAt === null) return false;
  return (
    businessDate(soldOutAt, reset.timezone, reset.cutoff) <
    businessDate(reset.now, reset.timezone, reset.cutoff)
  );
}
