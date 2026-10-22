"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function EndAccessForm({ action, grantId }: { action: Action; grantId: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="grantId" value={grantId} />
      <SubmitButton variant="outline" pendingLabel="Ending">
        End access now
      </SubmitButton>
      <FormMessage state={state} />
    </form>
  );
}
