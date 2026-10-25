"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * The guest's pay step (UX_8.4). First "Pay", which opens an attempt for what is due. In the
 * sandbox the next step stands in for the gateway: the buttons send the same signed webhook a real
 * gateway sends. Nothing here ever marks a bill paid by itself.
 */
export function PayPanel({
  token,
  amountLabel,
  sandbox,
  start,
  complete,
}: {
  token: string;
  amountLabel: string;
  sandbox: boolean;
  start: Action;
  complete: Action;
}) {
  const [startState, startAction] = useActionState(start, IDLE);
  const [doneState, doneAction] = useActionState(complete, IDLE);
  const started = startState.status === "ok";

  return (
    <div className="flex flex-col gap-4">
      {!started ? (
        <form action={startAction} className="flex flex-col gap-3">
          <input type="hidden" name="token" value={token} />
          <FormMessage state={startState} />
          <SubmitButton size="lg" shape="pill" pendingLabel="Preparing">
            Pay {amountLabel}
          </SubmitButton>
        </form>
      ) : sandbox ? (
        <form action={doneAction} className="flex flex-col gap-3">
          <input type="hidden" name="token" value={token} />
          <p className="rounded-2xl border border-border bg-surface p-3 text-sm text-text-muted">
            Sandbox payment. No money moves. This stands in for the payment gateway.
          </p>
          <FormMessage state={doneState} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <SubmitButton
              size="lg"
              shape="pill"
              name="outcome"
              value="success"
              pendingLabel="Paying"
            >
              Complete payment of {amountLabel}
            </SubmitButton>
            <SubmitButton
              size="lg"
              shape="pill"
              variant="outline"
              name="outcome"
              value="failure"
              pendingLabel="Declining"
            >
              Decline
            </SubmitButton>
          </div>
        </form>
      ) : (
        <p className="text-text-muted">You will be taken to the payment page.</p>
      )}
    </div>
  );
}
