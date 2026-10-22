"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/input";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** Before opening a restaurant's data: a written reason and the time limit (UX_1.6.2). */
export function OpenAccessDialog({ action, organizationId, name }: { action: Action; organizationId: string; name: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Open support access to ${name}`}>
          Open access
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open access to {name}</DialogTitle>
          <DialogDescription>Access ends in 60 minutes. This is recorded and the owner is told.</DialogDescription>
        </DialogHeader>
        <form action={formAction} className="flex flex-col gap-4" noValidate>
          <input type="hidden" name="organizationId" value={organizationId} />
          <FormMessage state={state} />
          <Field label="Why do you need access?" htmlFor={`reason-${organizationId}`} hint="At least 10 characters. The owner sees this.">
            <Textarea id={`reason-${organizationId}`} name="reason" required minLength={10} maxLength={500} aria-describedby={`reason-${organizationId}-hint`} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <SubmitButton pendingLabel="Opening">Open read-only access</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
