"use client";

import { useActionState } from "react";
import { LayoutTemplate } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormMessage } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

/** "Start from a template": a copy is made that the Admin can edit. Templates are never live links. */
export function TemplateMenu({
  action,
  templates,
}: {
  action: Action;
  templates: { key: string; name: string; description: string }[];
}) {
  const [state, formAction] = useActionState(action, IDLE);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <LayoutTemplate aria-hidden="true" /> Start from a template
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel>A copy is made. Change it however you like.</DropdownMenuLabel>
          {templates.map((t) => (
            <form key={t.key} action={formAction}>
              <input type="hidden" name="templateKey" value={t.key} />
              <DropdownMenuItem asChild>
                <button type="submit" className="h-auto w-full flex-col items-start py-2 text-left">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-sm text-text-muted">{t.description}</span>
                </button>
              </DropdownMenuItem>
            </form>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <FormMessage state={state} />
    </>
  );
}
