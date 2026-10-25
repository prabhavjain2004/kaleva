"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function UnsubscribeForm({ action, token }: { action: Action; token: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      {state.status === "ok" ? null : (
        <SubmitButton size="lg" shape="pill" pendingLabel="Saving">
          Stop these emails
        </SubmitButton>
      )}
    </form>
  );
}
