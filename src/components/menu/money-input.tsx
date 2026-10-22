"use client";

import * as React from "react";
import { useId, useState } from "react";
import { formatInr, parseRupees } from "@/lib/money";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/cn";

function toText(paise: number | null): string {
  if (paise === null) return "";
  return formatInr(paise, { symbol: false, trimZeroDecimals: true }).replace(/,/g, "");
}

/**
 * Price entry (UX_3.1.5): rupees with up to two decimals, a rupee sign in front, the numeric keypad on phones. The
 * value that leaves this component is whole paise (or null while the box is empty), so no floating-point money
 * is ever sent anywhere.
 */
export function MoneyInput({
  label,
  valuePaise,
  onChange,
  error,
  hint,
  className,
  hideLabel = false,
  required,
  placeholder = "0",
  invalidMessage = "Enter a price in rupees, like 180 or 180.50.",
  ...rest
}: {
  label: string;
  valuePaise: number | null;
  onChange: (paise: number | null) => void;
  error?: string | undefined;
  hint?: string;
  className?: string;
  hideLabel?: boolean;
  required?: boolean;
  placeholder?: string;
  invalidMessage?: string;
} & Omit<
  React.ComponentProps<"input">,
  "value" | "onChange" | "type" | "inputMode" | "className" | "placeholder"
>) {
  const id = useId();
  const [text, setText] = useState(toText(valuePaise));
  const [invalid, setInvalid] = useState(false);

  // Follow the value when it changes from outside (a different dish, a reset), but not while typing a valid number.
  const [seen, setSeen] = useState(valuePaise);
  if (valuePaise !== seen) {
    setSeen(valuePaise);
    const parsed = text.trim() === "" ? null : parseRupees(text);
    if (parsed !== valuePaise) {
      setText(toText(valuePaise));
      setInvalid(false);
    }
  }

  const shown = error ?? (invalid ? invalidMessage : undefined);
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </Label>
      <div className="relative">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-text-muted"
        >
          ₹
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          required={required}
          placeholder={placeholder}
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? `${id}-error` : hint ? `${id}-hint` : undefined}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            if (next.trim() === "") {
              setInvalid(false);
              onChange(null);
              return;
            }
            const parsed = parseRupees(next);
            setInvalid(parsed === null);
            if (parsed !== null) onChange(parsed);
          }}
          onBlur={() => {
            const parsed = text.trim() === "" ? null : parseRupees(text);
            if (parsed !== null) setText(toText(parsed));
          }}
          className="h-(--input-height) w-full min-w-0 rounded-(--input-radius) border border-border-strong bg-surface pr-3 pl-8 text-base text-text tabular-nums placeholder:text-text-muted aria-invalid:border-danger"
          {...rest}
        />
      </div>
      {hint && !shown ? (
        <p id={`${id}-hint`} className="text-sm text-text-muted">
          {hint}
        </p>
      ) : null}
      {shown ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-danger">
          {shown}
        </p>
      ) : null}
    </div>
  );
}
