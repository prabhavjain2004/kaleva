"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { useT } from "@/components/public/locale-context";
import { IDLE, type ActionState } from "@/lib/http/action";
import { LOCALES, LOCALE_LABELS, type Locale } from "@/lib/i18n";
import { cn } from "@/lib/cn";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** Two buttons in the header of the guest screens. The choice is remembered (UX_9.7.1). */
export function LanguageSwitcher({ locale, action }: { locale: Locale; action: Action }) {
  const router = useRouter();
  const t = useT();
  const [state, formAction] = useActionState(action, IDLE);
  useEffect(() => {
    if (state.status === "ok") router.refresh();
  }, [state, router]);
  return (
    <form action={formAction} className="flex items-center gap-1" aria-label={t("language.label")}>
      {LOCALES.map((l) => (
        <button
          key={l}
          type="submit"
          name="locale"
          value={l}
          lang={l}
          aria-pressed={l === locale}
          className={cn(
            "min-h-9 rounded-(--button-radius) px-3 text-sm",
            l === locale ? "bg-restaurant-accent font-medium text-restaurant-on-accent" : "text-text-muted underline-offset-4 hover:underline",
          )}
        >
          {LOCALE_LABELS[l]}
        </button>
      ))}
    </form>
  );
}
