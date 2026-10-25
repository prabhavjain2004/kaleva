"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { PasswordField } from "@/components/shared/password-field";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** New people set a name and a password. The email is the one the invitation was sent to (UX_1.5.3). */
export function AcceptInvitationForm({
  action,
  token,
  email,
}: {
  action: Action;
  token: string;
  email: string;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <Field label="Email" htmlFor="email" hint="This is where the invitation was sent.">
        <Input id="email" value={email} readOnly aria-describedby="email-hint" />
      </Field>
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
      <PasswordField
        id="password"
        autoComplete="new-password"
        label="Choose a password"
        hint="Use at least 10 characters."
        error={fieldError(state, "password")}
      />
      <SubmitButton size="lg" shape="pill" pendingLabel="Joining">
        Accept and create account
      </SubmitButton>
    </form>
  );
}

export function AcceptExistingForm({ action, token }: { action: Action; token: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <SubmitButton size="lg" shape="pill" pendingLabel="Joining">
        Accept invitation
      </SubmitButton>
    </form>
  );
}
