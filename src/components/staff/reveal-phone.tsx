"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState<{ phone: string }>, formData: FormData) => Promise<ActionState<{ phone: string }>>;

/** "Show number": only for people who may see it. The number is fetched when asked for, and the view is recorded (UX_9.4.1). */
export function RevealPhone({ customerId, masked, action }: { customerId: string; masked: string; action: Action }) {
  const [state, formAction, pending] = useActionState(action, IDLE as ActionState<{ phone: string }>);
  const phone = state.status === "ok" ? state.data?.phone : null;
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="customerId" value={customerId} />
      <span className="font-mono text-lg" aria-live="polite">
        {phone ?? masked}
      </span>
      {phone ? null : (
        <Button type="submit" variant="outline" size="sm" disabled={pending}>
          {pending ? "Loading" : "Show number"}
        </Button>
      )}
      {state.status === "error" ? <span className="text-sm text-danger">{state.message}</span> : null}
    </form>
  );
}
