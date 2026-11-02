"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** While the live connection is up, a slow re-read is only a safety net. */
export const CONNECTED_REFRESH_MS = 60_000;
/** Without a live connection (not set up, dropped, or not allowed) the screen re-reads this often instead. */
export const FALLBACK_REFRESH_MS = 15_000;
/** A burst of events (one order touches several rows) becomes one re-read. */
export const EVENT_DEBOUNCE_MS = 400;
/** Tokens last an hour. Ask for a new one a little before that. */
const TOKEN_RENEW_MS = 50 * 60_000;
const RETRY_MS = 30_000;
const STREAM_URL = "https://realtime.ably.io/event-stream";

type TokenReply = { token?: string; channels?: string[]; live?: boolean };

/**
 * Keeps a server-rendered staff screen current (Tech_5.5.4, UX_5.5). It listens for "something changed" signals for one
 * outlet and re-reads the page when one arrives. Polling stays only as a slow fallback: every minute while the connection
 * is up, and every fifteen seconds while it is not. Nothing runs while the tab is hidden, and the page re-reads at once
 * when the tab comes back.
 */
export function useLiveRefresh(branchId: string): void {
  const router = useRouter();

  useEffect(() => {
    let stopped = false;
    let connected = false;
    let source: EventSource | null = null;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let renew: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    let lastRefresh = Date.now();

    const refresh = () => {
      lastRefresh = Date.now();
      if (document.visibilityState === "visible") router.refresh();
    };

    // Ticks at the fast rate, and while the connection is up only acts once the slow interval has passed since the last re-read.
    const schedulePoll = () => {
      poll = setInterval(() => {
        if (connected && Date.now() - lastRefresh < CONNECTED_REFRESH_MS) return;
        refresh();
      }, FALLBACK_REFRESH_MS);
    };

    const closeStream = () => {
      source?.close();
      source = null;
      connected = false;
    };

    const connect = async () => {
      try {
        const res = await fetch("/api/realtime/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ branchId }),
          cache: "no-store",
        });
        if (!res.ok) throw new Error("token");
        const reply = (await res.json()) as TokenReply;
        const channels = reply.channels ?? [];
        if (stopped || !reply.live || !reply.token || channels.length === 0 || typeof EventSource === "undefined") {
          return;
        }
        const url = `${STREAM_URL}?v=1.2&accessToken=${encodeURIComponent(reply.token)}&channels=${encodeURIComponent(channels.join(","))}`;
        const stream = new EventSource(url);
        source = stream;
        stream.onopen = () => {
          connected = true;
        };
        stream.onmessage = () => {
          clearTimeout(debounce);
          debounce = setTimeout(refresh, EVENT_DEBOUNCE_MS);
        };
        stream.onerror = () => {
          // The browser retries by itself. Until it is back, the faster fallback applies.
          connected = false;
        };
        renew = setTimeout(() => {
          closeStream();
          void connect();
        }, TOKEN_RENEW_MS);
      } catch {
        if (!stopped) renew = setTimeout(() => void connect(), RETRY_MS);
      }
    };

    const onVisible = () => refresh();
    document.addEventListener("visibilitychange", onVisible);
    schedulePoll();
    void connect();

    return () => {
      stopped = true;
      closeStream();
      clearTimeout(debounce);
      clearTimeout(renew);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router, branchId]);
}
