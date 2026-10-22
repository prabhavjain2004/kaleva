"use client";

import * as React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, TriangleAlert } from "lucide-react";
import { IDLE, type ActionState } from "@/lib/http/action";
import { cn } from "@/lib/cn";

type Action<T> = (previous: ActionState<T>, formData: FormData) => Promise<ActionState<T>>;
type Fields = Record<string, string | number | boolean | null | undefined>;
type Notice = { tone: "ok" | "error"; text: string } | null;

type Runner = {
  /** Calls a Server Action with these fields. Shows the result in the status line and refreshes the page on success. */
  run: <T>(
    action: Action<T>,
    fields: Fields,
    options?: { refresh?: boolean },
  ) => Promise<ActionState<T>>;
  pending: boolean;
  notice: Notice;
  clearNotice: () => void;
};

const RunnerContext = createContext<Runner | null>(null);

/**
 * One place that runs the builder's Server Actions (Tech_0.7.1): it builds the form data, keeps a single status line
 * ("Saved", or what went wrong in words) and refreshes the server-rendered page, so the screen always shows what the
 * server holds.
 */
export function MenuRunnerProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [inFlight, setInFlight] = useState(0);
  const [, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const run = useCallback(
    async <T,>(
      action: Action<T>,
      fields: Fields,
      options: { refresh?: boolean } = {},
    ): Promise<ActionState<T>> => {
      const fd = new FormData();
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined || value === null) continue;
        fd.set(key, typeof value === "boolean" ? String(value) : String(value));
      }
      setInFlight((n) => n + 1);
      try {
        const result = await action(IDLE as ActionState<T>, fd);
        clearTimeout(timer.current);
        if (result.status === "error") {
          setNotice({ tone: "error", text: result.message });
        } else {
          setNotice({
            tone: "ok",
            text: result.status === "ok" && result.message ? result.message : "Saved",
          });
          timer.current = setTimeout(() => setNotice(null), 4000);
          if (options.refresh !== false) startTransition(() => router.refresh());
        }
        return result;
      } catch {
        const text = "We could not reach the server. Check your connection and try again.";
        setNotice({ tone: "error", text });
        return { status: "error", message: text };
      } finally {
        setInFlight((n) => n - 1);
      }
    },
    [router],
  );

  const value = useMemo<Runner>(
    () => ({ run, pending: inFlight > 0, notice, clearNotice: () => setNotice(null) }),
    [run, inFlight, notice],
  );
  return <RunnerContext value={value}>{children}</RunnerContext>;
}

export function useMenuRun(): Runner {
  const ctx = useContext(RunnerContext);
  if (!ctx) throw new Error("useMenuRun must be used inside MenuRunnerProvider");
  return ctx;
}

/** The small status line: working, saved, or what went wrong. Announced politely to screen readers. */
export function MenuStatus({ className }: { className?: string }) {
  const { pending, notice } = useMenuRun();
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-6 items-center gap-1.5 text-sm",
        notice?.tone === "error" ? "text-danger" : "text-text-muted",
        className,
      )}
    >
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Saving
        </>
      ) : notice ? (
        <>
          {notice.tone === "error" ? (
            <TriangleAlert className="size-4" aria-hidden="true" />
          ) : (
            <Check className="size-4 text-success" aria-hidden="true" />
          )}
          {notice.text}
        </>
      ) : null}
    </p>
  );
}
