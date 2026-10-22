/**
 * Plain-words helpers shared by the server and the builder (UX_3.2.1). No imports from the database
 * or the server, so client components can use this file through `@/modules/menu/client`.
 */
export type SelectionRule = { minSelect: number; maxSelect: number | null };

/** "Required. Choose 1." or "Optional. Choose up to 3." */
export function describeSelection({ minSelect, maxSelect }: SelectionRule): string {
  const required = minSelect >= 1;
  const lead = required ? "Required." : "Optional.";
  if (maxSelect === null) {
    return required ? `${lead} Choose at least ${minSelect}.` : `${lead} Choose any number.`;
  }
  if (required && minSelect === maxSelect) return `${lead} Choose ${maxSelect}.`;
  if (required) return `${lead} Choose ${minSelect} to ${maxSelect}.`;
  return `${lead} Choose up to ${maxSelect}.`;
}

export function priceRange(prices: readonly number[]): { min: number; max: number } | null {
  if (prices.length === 0) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

export type ScheduleWindowView = {
  days: readonly number[];
  startMinute: number;
  endMinute: number;
};

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** "Mon to Sat", "Mon, Wed and Fri" or "Every day". Days are ISO weekdays (1 = Monday). */
export function describeDays(days: readonly number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (sorted.length === 7) return "Every day";
  if (sorted.length === 0) return "No days";
  const contiguous = sorted.every((d, i) => i === 0 || d === (sorted[i - 1] as number) + 1);
  const name = (d: number) => DAY_NAMES[d - 1] as string;
  if (sorted.length >= 3 && contiguous)
    return `${name(sorted[0] as number)} to ${name(sorted[sorted.length - 1] as number)}`;
  const names = sorted.map(name);
  if (names.length === 1) return names[0] as string;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** 420 -> "7:00 am", 0 -> "12:00 am", 780 -> "1:00 pm". */
export function describeMinute(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const suffix = h < 12 ? "am" : "pm";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** "Mon to Sat, 7:00 am to 11:00 am". Several windows are joined with semicolons. */
export function describeWindows(windows: readonly ScheduleWindowView[]): string {
  if (windows.length === 0) return "Always available";
  return windows
    .map(
      (w) =>
        `${describeDays(w.days)}, ${describeMinute(w.startMinute)} to ${describeMinute(w.endMinute)}`,
    )
    .join("; ");
}
