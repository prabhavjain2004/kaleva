"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { FormMessage, SubmitButton, fieldError } from "@/components/shared/form";
import { IDLE, type ActionState } from "@/lib/http/action";
import type { PermissionId, PermissionLimits } from "@/modules/access/catalog";
import { PermissionMatrix } from "./permission-matrix";

type Action = (previous: ActionState, formData: FormData) => Promise<ActionState>;

export function AccessLevelEditor({
  save,
  remove,
  initial,
  memberCount,
  inventoryEnabled = false,
}: {
  save: Action;
  remove?: Action;
  initial: {
    id?: string;
    name: string;
    description: string;
    permissions: PermissionId[];
    limits: PermissionLimits;
  };
  memberCount: number;
  /** Stock permissions are listed only for a restaurant that has the Inventory add-on. */
  inventoryEnabled?: boolean;
}) {
  const [state, formAction] = useActionState(save, IDLE);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const [permissions, setPermissions] = useState<PermissionId[]>(initial.permissions);
  const [limits, setLimits] = useState<PermissionLimits>(initial.limits);
  const dirty =
    name !== initial.name ||
    description !== initial.description ||
    JSON.stringify([...permissions].sort()) !== JSON.stringify([...initial.permissions].sort()) ||
    JSON.stringify(limits) !== JSON.stringify(initial.limits);
  // Warn before leaving with unsaved changes (web interface guidelines).
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const cleanLimits = Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== undefined));
  const payload = JSON.stringify({
    ...(initial.id ? { id: initial.id } : {}),
    name,
    description,
    permissions,
    limits: cleanLimits,
  });

  return (
    <div className="flex flex-col gap-6">
      <form action={formAction} className="flex flex-col gap-6" noValidate>
        <input type="hidden" name="payload" value={payload} />
        <FormMessage state={state} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="level-name" error={fieldError(state, "name")}>
            <Input
              id="level-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={60}
              aria-invalid={fieldError(state, "name") ? true : undefined}
              aria-describedby={fieldError(state, "name") ? "level-name-error" : undefined}
            />
          </Field>
          <Field
            label="Short description"
            htmlFor="level-description"
            hint="Shown to Admins when choosing an access level."
          >
            <Textarea
              id="level-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              rows={2}
              className="min-h-0"
              aria-describedby="level-description-hint"
            />
          </Field>
        </div>
        <PermissionMatrix
          value={permissions}
          onChange={setPermissions}
          limits={limits}
          onLimitsChange={setLimits}
          inventoryEnabled={inventoryEnabled}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <Button asChild variant="ghost">
            <Link href="/app/access">Cancel</Link>
          </Button>
          <SubmitButton size="lg" pendingLabel="Saving">
            {initial.id ? "Save changes" : "Create access level"}
          </SubmitButton>
        </div>
      </form>
      {initial.id && remove ? (
        <DeleteLevel
          remove={remove}
          id={initial.id}
          name={initial.name}
          memberCount={memberCount}
        />
      ) : null}
    </div>
  );
}

function DeleteLevel({
  remove,
  id,
  name,
  memberCount,
}: {
  remove: Action;
  id: string;
  name: string;
  memberCount: number;
}) {
  const [state, formAction] = useActionState(remove, IDLE);
  return (
    <section
      aria-labelledby="delete-title"
      className="rounded-(--card-radius) border border-border p-4"
    >
      <h2 id="delete-title" className="text-lg font-semibold">
        Delete this access level
      </h2>
      {memberCount > 0 ? (
        <p className="pt-1 text-text-muted">
          {memberCount} {memberCount === 1 ? "person uses" : "people use"} this access level. Move
          them to another level first.
        </p>
      ) : (
        <p className="pt-1 text-text-muted">No one uses this level, so it can be removed.</p>
      )}
      <FormMessage state={state} className="mt-3" />
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="outline" className="mt-3" disabled={memberCount > 0}>
            <Trash2 aria-hidden="true" /> Delete access level
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {name}?</DialogTitle>
            <DialogDescription>
              This cannot be undone. Nobody uses this level right now.
            </DialogDescription>
          </DialogHeader>
          <form action={formAction}>
            <input type="hidden" name="id" value={id} />
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Keep access level</Button>
              </DialogClose>
              <SubmitButton variant="danger" pendingLabel="Deleting">
                Delete access level
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
