/**
 * Screens that are built but switched off on purpose (owner decision, 2026-10-25, braindump A97).
 * Nothing links to them, the proxy answers 404 for the page addresses, and the print bridge routes answer 404 too.
 * The code, tables and services are untouched, so bringing one back means deleting its entry here and putting its
 * link back (navigation in `modules/access/evaluate.ts`, Settings in `settings/layout.tsx`).
 */
export const HIDDEN_PATH_PREFIXES: readonly string[] = [
  // Back office
  "/app/inventory",
  "/app/purchases",
  "/app/expenses",
  "/app/guests",
  // Settings: plan and subscription, printers, integrations
  "/app/settings/subscription",
  "/app/settings/printers",
  "/app/settings/integrations",
  // Printing through a printer
  "/app/print",
  "/api/print",
];

export function isHiddenPath(pathname: string): boolean {
  return HIDDEN_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
