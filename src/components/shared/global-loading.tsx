"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Spinner } from "@/components/ui/spinner";

/** A wait shorter than this never shows the screen, so quick actions do not flash it. */
const SHOW_AFTER_MS = 200;
/** Once shown, it stays at least this long, so it reads as one calm state and not a flicker. */
const MIN_VISIBLE_MS = 400;
/** A request counts as caused by a person when it starts within this long of a click or submit. */
const INTERACTION_WINDOW_MS = 1000;
/** A link click that never starts a request (a cached page) is considered done after this long. */
const LINK_HOLD_MS = 1200;
/** Safety net: the screen never stays up longer than this, whatever happens. */
const MAX_VISIBLE_MS = 20_000;
/** Requests the app makes by itself. They never show the screen. */
const IGNORED_PATHS = ["/_next/", "/api/health", "/api/realtime", "/api/handle-check"];

/** A link to another page of this site, opened in this tab. A hash-only change or the same page does not count. */
function isPageChangeClick(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const anchor = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor || anchor.hasAttribute("download")) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  return url.pathname + url.search !== window.location.pathname + window.location.search;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Background prefetches (Next.js warms links as they scroll into view) are not waits the person caused. */
function isPrefetch(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = new Headers(
    init?.headers ?? (typeof input === "object" && "headers" in input ? input.headers : undefined),
  );
  return headers.has("next-router-prefetch") || headers.get("purpose") === "prefetch";
}

/**
 * The loading screen for every wait the person started: a click on a link, a button that saves, a form submit. It looks
 * at clicks and at the requests that follow them, so no page or button needs its own code. It shows a ring and one plain
 * word after a short wait (UX_0.6.8) and respects reduced motion. Screens that show their own `PageLoading` keep it and
 * this one stays out of the way.
 */
export function GlobalLoading() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const endLinkHold = useRef<(() => void) | null>(null);

  useEffect(() => {
    let holds = 0;
    let shown = false;
    let shownAt = 0;
    let lastInteraction = Number.NEGATIVE_INFINITY;
    let showTimer: ReturnType<typeof setTimeout> | undefined;
    let hideTimer: ReturnType<typeof setTimeout> | undefined;
    let safetyTimer: ReturnType<typeof setTimeout> | undefined;
    let linkTimer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      if (holds > 0) {
        clearTimeout(hideTimer);
        hideTimer = undefined;
        if (shown || showTimer) return;
        showTimer = setTimeout(() => {
          showTimer = undefined;
          if (holds === 0) return;
          shown = true;
          shownAt = Date.now();
          setVisible(true);
          safetyTimer = setTimeout(() => {
            holds = 0;
            update();
          }, MAX_VISIBLE_MS);
        }, SHOW_AFTER_MS);
        return;
      }
      clearTimeout(showTimer);
      showTimer = undefined;
      if (!shown || hideTimer) return;
      hideTimer = setTimeout(
        () => {
          hideTimer = undefined;
          shown = false;
          clearTimeout(safetyTimer);
          setVisible(false);
        },
        Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt)),
      );
    };

    /** Starts a wait. The returned function ends it, and is safe to call more than once. */
    const hold = () => {
      let done = false;
      holds += 1;
      update();
      return () => {
        if (done) return;
        done = true;
        holds = Math.max(0, holds - 1);
        update();
      };
    };

    const stopLinkHold = () => {
      clearTimeout(linkTimer);
      endLinkHold.current?.();
      endLinkHold.current = null;
    };

    const onClick = (e: MouseEvent) => {
      lastInteraction = Date.now();
      let pageChange = false;
      try {
        pageChange = isPageChangeClick(e);
      } catch {
        // A malformed link must never break the click.
      }
      if (!pageChange) return;
      stopLinkHold();
      const end = hold();
      endLinkHold.current = end;
      linkTimer = setTimeout(stopLinkHold, LINK_HOLD_MS);
    };
    const onSubmit = () => {
      lastInteraction = Date.now();
    };

    const originalFetch = window.fetch;
    const trackedFetch: typeof window.fetch = function (input, init) {
      let end: (() => void) | null = null;
      try {
        if (Date.now() - lastInteraction <= INTERACTION_WINDOW_MS) {
          const url = new URL(requestUrl(input), window.location.href);
          const own = url.origin === window.location.origin;
          if (
            own &&
            !IGNORED_PATHS.some((p) => url.pathname.startsWith(p)) &&
            !isPrefetch(input, init)
          ) {
            end = hold();
          }
        }
      } catch {
        // Tracking is a courtesy. The request itself always goes ahead.
      }
      const request = originalFetch.call(window, input, init);
      if (end) request.then(end, end);
      return request;
    };
    window.fetch = trackedFetch;
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);

    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      if (window.fetch === trackedFetch) window.fetch = originalFetch;
      for (const t of [showTimer, hideTimer, safetyTimer, linkTimer]) clearTimeout(t);
      endLinkHold.current = null;
    };
  }, []);

  // The new page has arrived: a link click is no longer waiting for anything.
  useEffect(() => {
    endLinkHold.current?.();
    endLinkHold.current = null;
  }, [pathname]);

  return (
    <>
      <p role="status" className="sr-only">
        {visible ? "Loading" : ""}
      </p>
      {visible ? (
        <div
          data-global-loading
          aria-hidden="true"
          className="animate-fade-in fixed inset-0 z-[90] flex cursor-progress items-center justify-center bg-bg/60"
        >
          <div className="flex flex-col items-center gap-3 rounded-(--card-radius) border border-border bg-surface px-8 py-6 shadow-overlay">
            <Spinner size="lg" label="" />
            <p className="text-sm text-text-muted">Loading</p>
          </div>
        </div>
      ) : null}
    </>
  );
}
