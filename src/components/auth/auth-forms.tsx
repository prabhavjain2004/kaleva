"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { PasswordField } from "@/components/shared/password-field";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function SignUpForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="Your name" htmlFor="name" error={fieldError(state, "name")}>
        <Input
          id="name"
          name="name"
          defaultValue={fieldValue(state, "name")}
          autoComplete="name"
          required
          aria-invalid={fieldError(state, "name") ? true : undefined}
          aria-describedby={fieldError(state, "name") ? "name-error" : undefined}
        />
      </Field>
      <Field label="Email" htmlFor="email" error={fieldError(state, "email")}>
        <Input
          id="email"
          name="email"
          defaultValue={fieldValue(state, "email")}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          aria-invalid={fieldError(state, "email") ? true : undefined}
          aria-describedby={fieldError(state, "email") ? "email-error" : undefined}
        />
      </Field>
      <PasswordField
        id="password"
        autoComplete="new-password"
        hint="Use at least 10 characters."
        error={fieldError(state, "password")}
      />
      <SubmitButton size="lg" shape="pill" pendingLabel="Creating account">
        Create account
      </SubmitButton>
    </form>
  );
}

export function ForgotPasswordForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="Email" htmlFor="email" error={fieldError(state, "email")}>
        <Input
          id="email"
          name="email"
          defaultValue={fieldValue(state, "email")}
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          aria-invalid={fieldError(state, "email") ? true : undefined}
          aria-describedby={fieldError(state, "email") ? "email-error" : undefined}
        />
      </Field>
      <SubmitButton size="lg" shape="pill" pendingLabel="Sending">
        Send reset link
      </SubmitButton>
      <p className="text-center text-sm">
        <Link href="/sign-in" className="text-primary underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export function ResetPasswordForm({ action, token }: { action: Action; token: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <PasswordField
        id="password"
        label="New password"
        autoComplete="new-password"
        hint="Use at least 10 characters."
        error={fieldError(state, "password")}
      />
      <SubmitButton size="lg" shape="pill" pendingLabel="Saving">
        Set new password
      </SubmitButton>
    </form>
  );
}

/** "Resend email" is disabled for 30 seconds after each send (UX_1.1.2). */
export function ResendEmail({
  action,
  email,
  startsLocked,
}: {
  action: Action;
  email: string;
  startsLocked: boolean;
}) {
  const [seconds, setSeconds] = useState(startsLocked ? 30 : 0);
  // The wrapper starts the 30 second lock after a send, from an event rather than an effect.
  const wrapped: Action = async (previous, formData) => {
    const result = await action(previous, formData);
    if (result.status === "ok") setSeconds(30);
    return result;
  };
  const [state, formAction] = useActionState(wrapped, IDLE);
  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="email" value={email} />
      <FormMessage state={state} />
      <Button
        type="submit"
        variant="outline"
        size="lg"
        shape="pill"
        disabled={seconds > 0}
        aria-disabled={seconds > 0}
      >
        {seconds > 0 ? `Resend email in ${seconds}s` : "Resend email"}
      </Button>
      {seconds > 0 ? <Alert tone="info">Check your spam folder too.</Alert> : null}
    </form>
  );
}
