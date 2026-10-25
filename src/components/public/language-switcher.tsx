"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { useT } from "@/components/public/locale-context";
import { IDLE, type ActionState } from "@/lib/http/action";
import { LOCALES, LOCALE_LABELS, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/cn";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Two buttons in the header of the guest screens. The choice is remembered (UX_9.7.1). `onAccent` is for a placement on the
 * restaurant's accent colour, where the text colour is the computed on-accent one.
 */
export function LanguageSwitcher({
  locale,
  action,
  onAccent = false,
}: {
  locale: Locale;
  action: Action;
  onAccent?: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const [state, formAction] = useActionState(action, IDLE);
  useEffect(() => {
    if (state.status === "ok") router.refresh();
  }, [state, router]);
  return (
    <form
      action={formAction}
      className={cn(
        "flex items-center gap-0.5 rounded-full p-0.5",
        onAccent
          ? "bg-[color-mix(in_srgb,var(--color-restaurant-on-accent)_16%,transparent)]"
          : "border border-border bg-surface",
      )}
      aria-label={t("language.label")}
    >
      {LOCALES.map((l) => (
        <button
          key={l}
          type="submit"
          name="locale"
          value={l}
          lang={l}
          aria-pressed={l === locale}
          className={cn(
            "min-h-9 rounded-full px-3.5 text-sm transition-colors duration-(--duration-fast)",
            l === locale
              ? onAccent
                ? "bg-restaurant-on-accent font-medium text-restaurant-accent"
                : "bg-restaurant-accent font-medium text-restaurant-on-accent"
              : onAccent
                ? "text-restaurant-on-accent"
                : "text-text-muted",
          )}
        >
          {LOCALE_LABELS[l]}
        </button>
      ))}
    </form>
  );
}
