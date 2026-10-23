/**
 * Standard cancellation reasons (Tech_5.7.3, UX_5.2.5). A separate file so client components can
 * read the list without pulling in the server-only cancellation service.
 */
export const CANCELLATION_REASONS = [
  "Item unavailable",
  "Kitchen closed",
  "Table problem",
  "Guest changed mind",
  "Customer walked out",
  "Other",
] as const;
