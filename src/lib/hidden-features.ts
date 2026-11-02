/**
 * Screens that are built but switched off on purpose (owner decision, braindump A97). Nothing links to them and the
 * proxy answers 404 for the page addresses. Bringing one back means deleting its entry here and putting its link back
 * (navigation in `modules/access/evaluate.ts`, Settings in `settings/layout.tsx`).
 *
 * Empty since the printer and integration screens were removed with their tables (issue #88).
 */
export const HIDDEN_PATH_PREFIXES: readonly string[] = [];

export function isHiddenPath(pathname: string): boolean {
  return HIDDEN_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
