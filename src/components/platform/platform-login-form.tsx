"use client";

import { useActionState } from "react";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { PasswordField } from "@/components/shared/password-field";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** Two steps: the password, then the one-time code from an authenticator app (UX_1.6.1). */
export function PlatformLoginForm({ passwordAction, codeAction }: { passwordAction: Action; codeAction: Action }) {
  const [pw, pwAction] = useActionState(passwordAction, IDLE);
  const [code, codeFormAction] = useActionState(codeAction, IDLE);
  const needCode = pw.status === "ok";
  if (needCode) {
    return (
      <form action={codeFormAction} className="flex flex-col gap-4" noValidate>
        <FormMessage state={pw} />
        <FormMessage state={code} />
        <Field label="One-time code" htmlFor="code" hint="Six digits from your authenticator app.">
          <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus aria-describedby="code-hint" className="font-mono tracking-widest" />
        </Field>
        <SubmitButton size="lg" pendingLabel="Checking">
          Sign in to the platform
        </SubmitButton>
      </form>
    );
  }
  return (
    <form action={pwAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={pw} />
      <Field label="Email" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required />
      </Field>
      <PasswordField id="password" />
      <SubmitButton size="lg" pendingLabel="Checking">
        Continue
      </SubmitButton>
    </form>
  );
}
