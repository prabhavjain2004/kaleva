"use client";

import * as React from "react";
import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/cn";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Switch } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { FormMessage, SubmitButton, fieldError, fieldValue } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const FormStateContext = createContext<ActionState>(IDLE);
export const useFormState = () => useContext(FormStateContext);

/**
 * A form around a Server Action (UX_0.6.8). Field components inside it read the action's result from context, so server
 * pages can compose forms without passing render functions. It warns before leaving with unsaved changes and keeps typed
 * text after an error.
 */
export function ActionForm({
  action,
  children,
  submit = "Save",
  pending = "Saving",
  className,
  hideSubmit = false,
  submitVariant,
  onSuccess,
}: {
  action: Action;
  children?: React.ReactNode;
  submit?: string;
  pending?: string;
  className?: string;
  hideSubmit?: boolean;
  submitVariant?: "primary" | "outline" | "danger" | "secondary";
  onSuccess?: () => void;
}) {
  const [state, formAction] = useActionState(action, IDLE);
  // The form is "dirty" from the first change until a later result arrives, so a saved form stops warning.
  const [dirtyFor, setDirtyFor] = useState<ActionState | null>(null);
  const dirty = dirtyFor !== null && (state === dirtyFor || state.status !== "ok");
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "ok") onSuccess?.();
    // onSuccess is a caller callback; running it again on identity change would repeat side effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <FormStateContext value={state}>
      <form
        ref={ref}
        action={formAction}
        noValidate
        onChange={() => setDirtyFor(state)}
        className={cn("flex flex-col gap-4", className)}
      >
        <FormMessage state={state} />
        {children}
        {hideSubmit ? null : (
          <div>
            <SubmitButton
              pendingLabel={pending}
              {...(submitVariant ? { variant: submitVariant } : {})}
            >
              {submit}
            </SubmitButton>
          </div>
        )}
      </form>
    </FormStateContext>
  );
}

type FieldProps = {
  name: string;
  label: string;
  hint?: string;
  className?: string;
};

function describedBy(id: string, state: ActionState, name: string, hint?: string) {
  if (fieldError(state, name)) return `${id}-error`;
  return hint ? `${id}-hint` : undefined;
}

export function TextField({
  name,
  label,
  hint,
  className,
  defaultValue,
  ...props
}: FieldProps & { defaultValue?: string | number | null | undefined } & Omit<
    React.ComponentProps<"input">,
    "name" | "defaultValue"
  >) {
  const state = useFormState();
  const id = useId();
  return (
    <Field
      label={label}
      htmlFor={id}
      {...(hint ? { hint } : {})}
      error={fieldError(state, name)}
      {...(className ? { className } : {})}
    >
      <Input
        id={id}
        name={name}
        {...(props.value !== undefined
          ? {}
          : {
              defaultValue:
                fieldValue(state, name) ?? (defaultValue == null ? "" : String(defaultValue)),
            })}
        aria-invalid={fieldError(state, name) ? true : undefined}
        aria-describedby={describedBy(id, state, name, hint)}
        {...props}
      />
    </Field>
  );
}

export function TextAreaField({
  name,
  label,
  hint,
  className,
  defaultValue,
  ...props
}: FieldProps & { defaultValue?: string | null | undefined } & Omit<
    React.ComponentProps<"textarea">,
    "name" | "defaultValue"
  >) {
  const state = useFormState();
  const id = useId();
  return (
    <Field
      label={label}
      htmlFor={id}
      {...(hint ? { hint } : {})}
      error={fieldError(state, name)}
      {...(className ? { className } : {})}
    >
      <Textarea
        id={id}
        name={name}
        {...(props.value !== undefined
          ? {}
          : {
              defaultValue:
                fieldValue(state, name) ?? (defaultValue == null ? "" : String(defaultValue)),
            })}
        aria-invalid={fieldError(state, name) ? true : undefined}
        aria-describedby={describedBy(id, state, name, hint)}
        {...props}
      />
    </Field>
  );
}

/** A native select: reliable on phones, keyboard friendly, and it submits with the form. */
export function SelectField({
  name,
  label,
  hint,
  className,
  defaultValue,
  options,
  disabled,
  autoComplete,
}: FieldProps & {
  defaultValue?: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  disabled?: boolean;
  autoComplete?: string;
}) {
  const state = useFormState();
  const id = useId();
  return (
    <Field
      label={label}
      htmlFor={id}
      {...(hint ? { hint } : {})}
      error={fieldError(state, name)}
      {...(className ? { className } : {})}
    >
      <select
        id={id}
        name={name}
        disabled={disabled}
        autoComplete={autoComplete}
        defaultValue={fieldValue(state, name) ?? defaultValue ?? options[0]?.value}
        aria-invalid={fieldError(state, name) ? true : undefined}
        aria-describedby={describedBy(id, state, name, hint)}
        className="h-(--input-height) w-full min-w-0 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A switch with a visible label and a sentence saying what each position does. */
export function SwitchField({
  name,
  label,
  description,
  defaultChecked,
  disabled,
  className,
}: {
  name: string;
  label: string;
  description?: string;
  defaultChecked?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <Switch
        id={id}
        name={name}
        defaultChecked={defaultChecked}
        disabled={disabled}
        aria-describedby={description ? `${id}-desc` : undefined}
      />
      <div className="flex flex-col gap-0.5 pt-2.5">
        <Label htmlFor={id}>{label}</Label>
        {description ? (
          <p id={`${id}-desc`} className="text-sm text-text-muted">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}
