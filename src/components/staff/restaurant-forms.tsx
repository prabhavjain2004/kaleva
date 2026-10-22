"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function CreateRestaurantForm({ action }: { action: Action }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage state={state} />
      <Field label="Restaurant name" htmlFor="name" error={fieldError(state, "name")}>
        <Input
          id="name"
          name="name"
          defaultValue={fieldValue(state, "name")}
          required
          autoComplete="organization"
          aria-invalid={fieldError(state, "name") ? true : undefined}
          aria-describedby={fieldError(state, "name") ? "name-error" : undefined}
        />
      </Field>
      <SubmitButton size="lg" pendingLabel="Creating">
        Create restaurant
      </SubmitButton>
    </form>
  );
}

export function RestaurantChoice({
  action,
  organizationId,
  name,
  role,
}: {
  action: Action;
  organizationId: string;
  name: string;
  role: string;
}) {
  const [, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <Button
        type="submit"
        variant="outline"
        size="lg"
        className="h-auto w-full justify-between py-3 text-left"
      >
        <span className="flex flex-col">
          <span className="text-base font-medium">{name}</span>
          <span className="text-sm font-normal text-text-muted">{role}</span>
        </span>
      </Button>
    </form>
  );
}
