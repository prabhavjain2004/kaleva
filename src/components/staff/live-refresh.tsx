"use client";

import { useLiveRefresh } from "./use-live-refresh";

/**
 * Keeps a server-rendered staff page live: it re-reads the page when something changes at the outlet, with a slow
 * fallback refresh if the live connection is down. It renders nothing. The inbox, kitchen and floor board use the same hook.
 */
export function LiveRefresh({ branchId }: { branchId: string }) {
  useLiveRefresh(branchId);
  return null;
}
