"use client";

import * as React from "react";
import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionState } from "@/lib/http/action";

/** A submit button that shows progress and cannot be pressed twice (UX_0.6.8). */
export function SubmitButton({
  children,
  pendingLabel,
  ...props
}: Omit<ButtonProps, "type"> & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending || props.disabled}
      aria-disabled={pending || props.disabled}
      {...props}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}

/** The form-level message: what went wrong and what to do. Field errors are shown next to fields instead. */
export function FormMessage({
  state,
  className,
}: {
  state: ActionState<unknown>;
  className?: string;
}) {
  const marker = useRef<HTMLSpanElement>(null);
  // After a failed submit, focus the first field with an error (web interface guidelines).
  useEffect(() => {
    if (state.status !== "error") return;
    marker.current?.closest("form")?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);
  if (state.status === "error") {
    // Field errors are shown next to their fields. Show the general message only when it adds something.
    return (
      <>
        <span ref={marker} />
        <Alert tone="danger" className={className} aria-live="assertive">
          {state.message}
        </Alert>
      </>
    );
  }
  if (state.status === "ok" && state.message) {
    return (
      <Alert tone="success" className={className}>
        {state.message}
      </Alert>
    );
  }
  return null;
}

export function fieldError(state: ActionState<unknown>, name: string): string | undefined {
  return state.status === "error" ? state.fields?.[name]?.[0] : undefined;
}

/** What the person typed before an error, so the field keeps its text. */
export function fieldValue(state: ActionState<unknown>, name: string): string | undefined {
  return state.status === "error" ? state.values?.[name] : undefined;
}
