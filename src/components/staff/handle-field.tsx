"use client";

import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fieldError, fieldValue } from "@/components/shared/form";
import { useFormState } from "@/components/shared/action-form";

type Availability =
  | { status: "available"; handle: string }
  | { status: "taken"; handle: string; suggestions: string[] }
  | { status: "yours"; handle: string }
  | { status: "invalid"; message: string; suggestions: string[] };

/**
 * The page address picker (UX_2.3.1): a fixed prefix, the input, and a live answer after a short pause. Uppercase is
 * accepted and shown in lowercase. Changing it later keeps the old address working.
 */
export function HandleField({
  name = "handle",
  defaultValue = "",
  prefix,
  city,
  changing = false,
}: {
  name?: string;
  defaultValue?: string;
  prefix: string;
  city?: string | undefined;
  /** True when the restaurant already has an address, so the redirect note is shown. */
  changing?: boolean;
}) {
  const state = useFormState();
  const id = useId();
  const [value, setValue] = useState(fieldValue(state, name) ?? defaultValue);
  const [result, setResult] = useState<Availability | null>(null);
  const [checking, setChecking] = useState(false);
  const serverError = fieldError(state, name);

  useEffect(() => {
    const handle = value.trim();
    if (!handle) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setChecking(true);
      try {
        const params = new URLSearchParams({ handle });
        if (city) params.set("city", city);
        const res = await fetch(`/api/handle-check?${params}`, { signal: controller.signal });
        if (res.ok) setResult((await res.json()) as Availability);
        else setResult(null);
      } catch {
        // Aborted or offline: leave the last answer. The server checks again on save.
      } finally {
        setChecking(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, city]);

  const lower = value !== value.toLowerCase();
  const shown = value.trim() ? result : null;
  let answer: { tone: "ok" | "bad" | "info"; text: string } | null = null;
  if (serverError) answer = { tone: "bad", text: serverError };
  else if (checking) answer = { tone: "info", text: "Checking" };
  else if (shown?.status === "available") answer = { tone: "ok", text: "Available" };
  else if (shown?.status === "yours") answer = { tone: "ok", text: "This is your address now" };
  else if (shown?.status === "taken") {
    const hint = shown.suggestions[0];
    answer = { tone: "bad", text: hint ? `Taken. Try ${hint}` : "Taken. Try another." };
  } else if (shown?.status === "invalid")
    answer = { tone: "bad", text: `Not allowed. ${shown.message}` };

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Your page address</Label>
      <div className="flex items-stretch gap-0">
        <span className="flex items-center rounded-l-(--input-radius) border border-r-0 border-border-strong bg-surface-sunken px-3 text-text-muted">
          {prefix}/
        </span>
        <Input
          id={id}
          name={name}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="rounded-l-none"
          aria-invalid={answer?.tone === "bad" ? true : undefined}
          aria-describedby={`${id}-help`}
        />
      </div>
      <div id={`${id}-help`} className="flex flex-col gap-0.5 text-sm" aria-live="polite">
        {answer ? (
          <p
            className={cn(
              answer.tone === "bad" && "text-danger",
              answer.tone === "ok" && "text-success",
              answer.tone === "info" && "text-text-muted",
            )}
          >
            {answer.text}
          </p>
        ) : null}
        {lower ? (
          <p className="text-text-muted">
            Addresses are not case sensitive. We will save it as {value.toLowerCase()}.
          </p>
        ) : null}
        <p className="text-text-muted">
          Use letters, numbers and dashes.
          {changing
            ? " Your old address will keep working and send people to the new one."
            : " You can change it later."}
        </p>
      </div>
    </div>
  );
}
