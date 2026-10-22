"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { ConnectionState } from "./connection-banner";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Connection state for live screens (UX_5.5, Tech_5.5.6): "offline" while the browser reports no
 * network, "reconnecting" for a short moment after it returns, otherwise "online".
 */
export function useConnectionState(): ConnectionState {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const [recovering, setRecovering] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onOnline = () => {
      setRecovering(true);
      timer = setTimeout(() => setRecovering(false), 2500);
    };
    const onOffline = () => {
      if (timer) clearTimeout(timer);
      setRecovering(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!online) return "offline";
  return recovering ? "reconnecting" : "online";
}
