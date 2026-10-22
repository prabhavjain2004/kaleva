import Link from "next/link";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import type { OnboardingState } from "@/modules/onboarding";

/**
 * The wizard stepper (UX_2.1.1): a list on the left on laptops and a compact progress bar on phones. A tick marks a step
 * that is done and any step can be reopened. The "about N minutes left" line updates as steps complete.
 */
export function SetupStepper({ state, current }: { state: OnboardingState; current: string }) {
  const doneCount = state.steps.filter((s) => s.status !== "todo").length;
  const index = Math.max(
    0,
    state.steps.findIndex((s) => s.id === current),
  );
  return (
    <>
      <div className="md:hidden">
        <p className="text-sm font-medium">
          Step {index + 1} of {state.steps.length}: {state.steps[index]?.title}
        </p>
        <div
          className="mt-2 h-2 overflow-hidden rounded-full bg-surface-sunken"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={state.steps.length}
          aria-valuenow={doneCount}
          aria-label="Setup progress"
        >
          <div
            className="h-full bg-primary"
            style={{ width: `${(doneCount / state.steps.length) * 100}%` }}
          />
        </div>
        <p className="mt-1 text-sm text-text-muted">{state.minutesLeftLabel}</p>
      </div>
      <nav aria-label="Setup steps" className="hidden md:block">
        <p className="mb-3 text-sm text-text-muted">{state.minutesLeftLabel}</p>
        <ol className="flex flex-col gap-1">
          {state.steps.map((s) => {
            const active = s.id === current;
            return (
              <li key={s.id}>
                <Link
                  href={`/app/setup?step=${s.id}`}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-(--button-radius) px-3 py-2 text-base",
                    active ? "bg-primary-soft font-medium text-primary" : "hover:bg-surface-sunken",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border text-sm",
                      s.status === "done"
                        ? "border-success bg-success text-on-status"
                        : "border-border-strong",
                    )}
                    aria-hidden="true"
                  >
                    {s.status === "done" ? <Check className="size-4" /> : null}
                  </span>
                  <span>
                    {s.title}
                    <span className="sr-only">
                      {s.status === "done" ? ", done" : s.status === "skipped" ? ", skipped" : ""}
                    </span>
                  </span>
                  {s.status === "skipped" ? (
                    <span className="ml-auto text-sm text-text-muted">Skipped</span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
