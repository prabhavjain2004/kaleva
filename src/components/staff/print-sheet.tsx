"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * The browser print page (UX_9.5.1): the document as plain text in a narrow column, a Print button,
 * and a way to say it worked. Everything but the paper is hidden when printing.
 */
export function PrintSheet({ jobId, text, widthMm, markPrinted }: { jobId: string; text: string; widthMm: number; markPrinted: Action }) {
  const [state, formAction] = useActionState(markPrinted, IDLE);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Button type="button" onClick={() => window.print()}>
          Print
        </Button>
        <form action={formAction} className="flex items-center gap-2">
          <input type="hidden" name="jobId" value={jobId} />
          <Button type="submit" variant="outline">
            It printed
          </Button>
          {state.status === "ok" ? <span role="status">Saved.</span> : null}
          {state.status === "error" ? <span role="alert" className="text-danger">{state.message}</span> : null}
        </form>
      </div>
      <pre
        className="mx-auto w-full overflow-x-auto rounded-(--card-radius) border border-border bg-paper p-3 font-mono text-sm leading-snug text-paper-ink print:border-0 print:p-0"
        style={{ maxWidth: `${widthMm === 58 ? 24 : 34}rem` }}
        aria-label="What will print"
      >
        {text}
      </pre>
    </div>
  );
}
