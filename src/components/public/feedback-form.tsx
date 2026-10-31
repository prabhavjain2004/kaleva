"use client";

import { useActionState } from "react";
import { useT } from "@/components/public/locale-context";
import { FormMessage, SubmitButton } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** One question after a paid visit: how was it? (UX_9.4). Five stars in words, an optional comment. */
export function FeedbackForm({ token, action }: { token: string; action: Action }) {
  const t = useT();
  const [state, formAction] = useActionState(action, IDLE);
  if (state.status === "ok") {
    return (
      <p role="status" className="text-center text-sm font-medium">
        {state.message}
      </p>
    );
  }
  return (
    <form action={formAction} className="flex flex-col gap-3 border-t border-dashed border-border pt-4 print:hidden">
      <input type="hidden" name="token" value={token} />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t("feedback.question")}</legend>
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-(--button-radius) border border-border-strong px-3 has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
              <input type="radio" name="rating" value={n} required className="sr-only" />
              <span aria-label={`${n} of 5`}>{n}</span>
            </label>
          ))}
        </div>
        <p className="text-xs text-text-muted">{t("feedback.scale")}</p>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        {t("feedback.comment")}
        <textarea name="comment" maxLength={500} rows={2} className="rounded-(--input-radius) border border-border-strong bg-surface p-2 text-base text-text" />
      </label>
      <FormMessage state={state} />
      <SubmitButton pendingLabel={t("feedback.sending")}>{t("feedback.send")}</SubmitButton>
    </form>
  );
}
