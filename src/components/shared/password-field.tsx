"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** Password input with a show and hide toggle (UX_1.1.2). */
export function PasswordField({
  id,
  name = "password",
  label = "Password",
  error,
  hint,
  autoComplete = "current-password",
}: {
  id: string;
  name?: string;
  label?: string;
  error?: string | undefined;
  hint?: string;
  autoComplete?: "current-password" | "new-password";
}) {
  const [visible, setVisible] = React.useState(false);
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <Field label={label} htmlFor={id} error={error} {...(hint ? { hint } : {})}>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="pr-12"
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute top-0 right-0 inline-flex size-11 items-center justify-center rounded-(--button-radius) text-text-muted hover:text-text"
        >
          {visible ? (
            <EyeOff className="size-5" aria-hidden="true" />
          ) : (
            <Eye className="size-5" aria-hidden="true" />
          )}
        </button>
      </div>
    </Field>
  );
}
