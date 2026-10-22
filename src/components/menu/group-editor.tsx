"use client";

import * as React from "react";
import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FieldErrors } from "@/lib/errors";
import { describeSelection } from "@/modules/menu/client";
import { ConfirmDelete } from "./confirm-delete";
import { MoneyInput } from "./money-input";
import { useMenuRun } from "./use-menu-run";
import { deleteGroupAction, saveGroupAction } from "@/app/(staff)/app/(shell)/menu/actions";

export type EditableGroup = {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number | null;
  itemCount: number;
  modifiers: { id: string; name: string; priceDeltaPaise: number; available: boolean }[];
};

type Choice = {
  key: string;
  id?: string;
  name: string;
  priceDeltaPaise: number | null;
  available: boolean;
};

let counter = 0;
const nextKey = () => `choice-${(counter += 1)}`;

/**
 * Create or edit a group of extras (UX_3.2.1): a name, whether customers must choose, how many, and a list of
 * choices with an optional extra price. A one-line summary says in plain words what customers will see.
 */
export function GroupEditorDialog({
  group,
  itemId,
  open,
  onOpenChange,
  canManage,
}: {
  /** Null creates a new group (and adds it to `itemId` when given). */
  group: EditableGroup | null;
  itemId?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
}) {
  const { run } = useMenuRun();
  const id = useId();
  const [name, setName] = useState(group?.name ?? "");
  const [minSelect, setMin] = useState(group?.minSelect ?? 0);
  const [maxText, setMaxText] = useState(
    group?.maxSelect === null || group === null ? "" : String(group?.maxSelect),
  );
  const [choices, setChoices] = useState<Choice[]>(
    group
      ? group.modifiers.map((m) => ({
          key: nextKey(),
          id: m.id,
          name: m.name,
          priceDeltaPaise: m.priceDeltaPaise,
          available: m.available,
        }))
      : [{ key: nextKey(), name: "", priceDeltaPaise: null, available: true }],
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const maxSelect = maxText.trim() === "" ? null : Number(maxText);
  const required = minSelect >= 1;
  const err = (key: string) => errors[key]?.[0];

  const save = async () => {
    setSaving(true);
    setErrors({});
    setMessage(null);
    const result = await run(saveGroupAction, {
      groupId: group?.id,
      itemId: group ? undefined : itemId,
      payload: JSON.stringify({
        name,
        minSelect,
        maxSelect: Number.isFinite(maxSelect as number) ? maxSelect : null,
        modifiers: choices
          .filter((c) => c.name.trim() !== "" || c.id)
          .map((c) => ({
            ...(c.id ? { id: c.id } : {}),
            name: c.name,
            priceDeltaPaise: c.priceDeltaPaise ?? 0,
            available: c.available,
          })),
      }),
    });
    setSaving(false);
    if (result.status === "error") {
      setErrors(result.fields ?? {});
      setMessage(result.message);
      return;
    }
    onOpenChange(false);
  };

  const remove = async () => {
    if (!group) return;
    setSaving(true);
    const result = await run(deleteGroupAction, { groupId: group.id });
    setSaving(false);
    if (result.status === "error") setMessage(result.message);
    else onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{group ? "Edit group of extras" : "Add a group of extras"}</DialogTitle>
          <DialogDescription>
            {group && group.itemCount > 1
              ? `This group is used by ${group.itemCount} dishes. Changes apply to all of them.`
              : "For example Dips, Spice level or Toppings."}
          </DialogDescription>
        </DialogHeader>
        {message ? <Alert tone="danger">{message}</Alert> : null}
        <Field label="Group name" htmlFor={`${id}-name`} error={err("name")}>
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={err("name") ? true : undefined}
            disabled={!canManage}
          />
        </Field>
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-required`}
            checked={required}
            disabled={!canManage}
            onCheckedChange={(on) => setMin(on ? Math.max(1, minSelect) : 0)}
            aria-describedby={`${id}-summary`}
          />
          <div className="flex flex-col gap-0.5 pt-2.5">
            <Label htmlFor={`${id}-required`}>Customers must choose</Label>
            <p id={`${id}-summary`} className="text-sm text-text-muted">
              {describeSelection({
                minSelect,
                maxSelect: Number.isFinite(maxSelect as number) ? maxSelect : null,
              })}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Choose at least" htmlFor={`${id}-min`} error={err("minSelect")}>
            <Input
              id={`${id}-min`}
              type="number"
              inputMode="numeric"
              min={0}
              max={50}
              value={minSelect}
              disabled={!canManage}
              onChange={(e) => setMin(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              aria-invalid={err("minSelect") ? true : undefined}
            />
          </Field>
          <Field
            label="Choose at most"
            htmlFor={`${id}-max`}
            hint="Leave empty for no limit."
            error={err("maxSelect")}
          >
            <Input
              id={`${id}-max`}
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={maxText}
              disabled={!canManage}
              onChange={(e) => setMaxText(e.target.value)}
              aria-invalid={err("maxSelect") ? true : undefined}
            />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-base font-medium">Choices</legend>
          {err("modifiers") ? (
            <p role="alert" className="text-sm text-danger">
              {err("modifiers")}
            </p>
          ) : null}
          <ul className="flex flex-col gap-3">
            {choices.map((c, i) => (
              <li key={c.key} className="grid grid-cols-[1fr_7.5rem_auto] items-start gap-2">
                <Field
                  label={`Choice ${i + 1} name`}
                  htmlFor={`${id}-c${c.key}`}
                  error={err(`modifiers.${i}.name`)}
                >
                  <Input
                    id={`${id}-c${c.key}`}
                    value={c.name}
                    maxLength={60}
                    placeholder="For example Mint chutney"
                    disabled={!canManage}
                    onChange={(e) =>
                      setChoices((list) =>
                        list.map((x) => (x.key === c.key ? { ...x, name: e.target.value } : x)),
                      )
                    }
                    aria-invalid={err(`modifiers.${i}.name`) ? true : undefined}
                  />
                </Field>
                <MoneyInput
                  label={`Choice ${i + 1} extra price`}
                  valuePaise={c.priceDeltaPaise}
                  placeholder="0"
                  disabled={!canManage}
                  error={err(`modifiers.${i}.priceDeltaPaise`)}
                  onChange={(paise) =>
                    setChoices((list) =>
                      list.map((x) => (x.key === c.key ? { ...x, priceDeltaPaise: paise } : x)),
                    )
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-7"
                  aria-label={`Remove choice ${i + 1}`}
                  disabled={!canManage || choices.length === 1}
                  onClick={() => setChoices((list) => list.filter((x) => x.key !== c.key))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <div>
            <Button
              variant="outline"
              size="sm"
              disabled={!canManage || choices.length >= 40}
              onClick={() =>
                setChoices((list) => [
                  ...list,
                  { key: nextKey(), name: "", priceDeltaPaise: null, available: true },
                ])
              }
            >
              <Plus aria-hidden="true" />
              Add a choice
            </Button>
          </div>
        </fieldset>
        <DialogFooter className="sm:justify-between">
          {group && canManage ? (
            <ConfirmDelete
              label="Delete group"
              prompt={
                group.itemCount > 0
                  ? `Delete ${group.name}? It is removed from ${group.itemCount} ${group.itemCount === 1 ? "dish" : "dishes"}.`
                  : `Delete ${group.name}?`
              }
              confirmLabel="Delete group"
              disabled={saving}
              onConfirm={remove}
            />
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            {canManage ? (
              <Button onClick={save} disabled={saving}>
                {saving ? "Saving" : "Save group"}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
