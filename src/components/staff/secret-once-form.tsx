"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState<{ secret: string }>, formData: FormData) => Promise<ActionState<{ secret: string }>>;

/**
 * A form whose result includes a secret that is shown once (an API key, a webhook signing secret).
 * The secret lives only in this component's state, in a read-only box, and is gone when the page is left.
 */
export function SecretOnceForm({
  action,
  submit,
  pending,
  children,
}: {
  action: Action;
  submit: string;
  pending: string;
  children: React.ReactNode;
}) {
  const [state, formAction] = useActionState(action, IDLE as ActionState<{ secret: string }>);
  const secret = state.status === "ok" ? state.data?.secret : undefined;
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      {secret ? (
        <div className="flex flex-col gap-2 rounded-(--card-radius) border border-warning p-3">
          <label htmlFor="secret-once" className="text-sm font-semibold">
            Copy this now. You will not see it again.
          </label>
          <input
            id="secret-once"
            readOnly
            value={secret}
            onFocus={(e) => e.currentTarget.select()}
            className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 font-mono text-sm"
          />
        </div>
      ) : null}
      {children}
      <div>
        <SubmitButton pendingLabel={pending}>{submit}</SubmitButton>
      </div>
    </form>
  );
}
