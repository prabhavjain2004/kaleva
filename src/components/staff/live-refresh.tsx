"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export const LIVE_REFRESH_MS = 5000;

/**
 * Keeps a server-rendered staff page live: while the tab is open and visible it re-reads the page every few seconds, and
 * straight away when the tab comes back to the front. It renders nothing. The inbox, kitchen and floor board do the same.
 */
export function LiveRefresh({ intervalMs = LIVE_REFRESH_MS }: { intervalMs?: number }) {
  const router = useRouter();

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = setInterval(refresh, intervalMs);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, intervalMs]);

  return null;
}
