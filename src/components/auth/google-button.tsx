"use client";

import { useActionState } from "react";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** The Google "G" in one colour (the text colour), so it follows the theme and needs no brand colours in the code. */
export function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z" />
    </svg>
  );
}

/** "Continue with Google" for sign-in and sign-up alike: a new person gets an account when they come back from Google. */
export function GoogleButton({ action, next }: { action: Action; next?: string }) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormMessage state={state} />
      <SubmitButton variant="outline" size="lg" shape="pill" pendingLabel="Opening Google">
        <GoogleMark />
        Continue with Google
      </SubmitButton>
    </form>
  );
}

/** A quiet "or" between the Google button and the email form. */
export function OrDivider() {
  return (
    <div
      className="flex items-center gap-3 text-sm text-text-muted"
      role="separator"
      aria-label="or"
    >
      <span className="h-px flex-1 bg-border" />
      or
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
