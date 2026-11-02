/**
 * Why a table was closed by hand (issue #74). A short list the floor screen offers, so closes with money unpaid can be counted and
 * grouped in the reports. The person may add a note beside it. The server checks the reason against this list when the screen sends it.
 */
export const TABLE_CLOSE_REASONS = [
  "Guest left without paying",
  "Staff meal",
  "Manager approved",
  "Order mistake",
  "Other",
] as const;

export type TableCloseReason = (typeof TABLE_CLOSE_REASONS)[number];

export function isTableCloseReason(value: string): value is TableCloseReason {
  return (TABLE_CLOSE_REASONS as readonly string[]).includes(value);
}

/**
 * A close is stored as "reason" or "reason: note". This splits it back, so a report can show the two apart. A reason that is not
 * on the list (a close from before the list existed) is returned whole as the reason.
 */
export function splitCloseNote(closeNote: string | null): { reason: string; note: string | null } {
  if (!closeNote) return { reason: "", note: null };
  for (const reason of TABLE_CLOSE_REASONS) {
    if (closeNote === reason) return { reason, note: null };
    if (closeNote.startsWith(`${reason}: `)) return { reason, note: closeNote.slice(reason.length + 2) };
  }
  return { reason: closeNote, note: null };
}
