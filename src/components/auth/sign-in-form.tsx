"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { PasswordField } from "@/components/shared/password-field";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function SignInForm({ action, next }: { action: Action; next?: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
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
      <PasswordField id="password" error={fieldError(state, "password")} />
      <SubmitButton size="lg" shape="pill" pendingLabel="Signing in">
        Sign in
      </SubmitButton>
      <p className="text-center text-sm">
        <Link href="/forgot-password" className="text-primary underline underline-offset-4">
          Forgot your password?
        </Link>
      </p>
    </form>
  );
}
