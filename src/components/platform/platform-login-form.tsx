"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { PasswordField } from "@/components/shared/password-field";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** Email and password (UX_1.6.1). */
export function PlatformLoginForm({ passwordAction }: { passwordAction: Action }) {
  const [pw, pwAction] = useActionState(passwordAction, IDLE);
  return (
    <form action={pwAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={pw} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </Field>
      <PasswordField id="password" />
      <SubmitButton size="lg" pendingLabel="Checking">
        Sign in to the platform
      </SubmitButton>
    </form>
  );
}
