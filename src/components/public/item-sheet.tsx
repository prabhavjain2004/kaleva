"use client";

import { useT } from "@/components/public/locale-context";
import * as React from "react";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { QtyStepper } from "@/components/shared/qty-stepper";
import { formatInr } from "@/lib/money";
import { cn } from "@/lib/cn";
import { describeSelection } from "@/modules/menu/client";
import type { PublicMenu } from "@/modules/publicsite/client";
import { MAX_LINE_QUANTITY, MAX_NOTE, type CartEntry } from "./cart-state";
import { MenuImage } from "./menu-image";

type Item = PublicMenu["items"][number];

/**
 * A dish in a bottom sheet (UX_4.7.1). Everyone sees the details. At a table with ordering open it also asks for the choices:
 * a size, the required extras first with a "Required" tag and the rule in words, optional extras, a short note and a quantity,
 * and the button says what it adds ("Add to order · ₹340"). The price shown is an estimate; the server decides the real one.
 */
export function ItemSheet({
  item,
  menu,
  open,
  onOpenChange,
  orderable,
  onAdd,
}: {
  item: Item | null;
  menu: PublicMenu;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderable: boolean;
  onAdd: (entry: Omit<CartEntry, "id">) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="mx-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto">
        {item ? (
          <ItemSheetBody
            key={item.id}
            item={item}
            menu={menu}
            orderable={orderable}
            onAdd={onAdd}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function ItemSheetBody({
  item,
  menu,
  orderable,
  onAdd,
  onDone,
}: {
  item: Item;
  menu: PublicMenu;
  orderable: boolean;
  onAdd: (entry: Omit<CartEntry, "id">) => void;
  onDone: () => void;
}) {
  const id = useId();
  const t = useT();
  const firstAvailable = item.variants.find((v) => v.available) ?? item.variants[0];
  const [variantId, setVariantId] = useState(firstAvailable?.id ?? "");
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [note, setNote] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [showErrors, setShowErrors] = useState(false);

  const variant = item.variants.find((v) => v.id === variantId);
  const sold = item.soldOut || item.variants.every((v) => !v.available);
  const m = item.imageAssetId ? menu.media[item.imageAssetId] : undefined;

  const groups = useMemo(
    () =>
      [...item.modifierGroups].sort((a, b) => Number(b.minSelect >= 1) - Number(a.minSelect >= 1)),
    [item.modifierGroups],
  );
  const chosenIds = Object.values(picked).flat();
  const extras = groups.flatMap((g) => g.modifiers.filter((mod) => chosenIds.includes(mod.id)));
  const unit = (variant?.pricePaise ?? 0) + extras.reduce((s, e) => s + e.priceDeltaPaise, 0);
  const total = unit * quantity;

  const problem = (groupId: string): string | null => {
    const g = groups.find((x) => x.id === groupId);
    if (!g) return null;
    const count = picked[groupId]?.length ?? 0;
    if (count < g.minSelect)
      return g.minSelect === 1
        ? `Choose one from ${g.name}.`
        : `Choose at least ${g.minSelect} from ${g.name}.`;
    if (g.maxSelect !== null && count > g.maxSelect)
      return `Choose up to ${g.maxSelect} from ${g.name}.`;
    return null;
  };
  const blocking = groups.map((g) => problem(g.id)).find(Boolean) ?? null;

  const toggle = (groupId: string, modifierId: string, single: boolean, max: number | null) =>
    setPicked((p) => {
      const current = p[groupId] ?? [];
      if (current.includes(modifierId))
        return { ...p, [groupId]: current.filter((x) => x !== modifierId) };
      if (single) return { ...p, [groupId]: [modifierId] };
      if (max !== null && current.length >= max) return p;
      return { ...p, [groupId]: [...current, modifierId] };
    });

  return (
    <div className="flex flex-col gap-5">
      {m ? (
        <div className="relative -mx-5 -mt-5 aspect-[4/3] overflow-hidden bg-surface-sunken sm:mx-0 sm:mt-0 sm:rounded-(--card-radius)">
          <MenuImage
            src={m.url}
            alt={item.name}
            sizes="(min-width: 640px) 36rem, 100vw"
            priority
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-1 pr-10">
        <SheetTitle
          className="flex items-start gap-2 text-2xl font-semibold"
          style={{ fontFamily: "var(--font-restaurant-heading)" }}
        >
          <DietaryMark kind={item.dietaryMark} className="mt-1.5" />
          {item.name}
        </SheetTitle>
        <SheetDescription className="text-base text-text-muted">
          {item.description ?? "No description yet."}
        </SheetDescription>
        {item.prepMinutes ? (
          <p className="text-sm text-text-muted">{t("menu.aboutMinutes", { minutes: item.prepMinutes })}</p>
        ) : null}
        {item.allergens ? (
          <p className="text-sm text-text-muted">Contains: {item.allergens}</p>
        ) : null}
      </div>

      {item.variants.length > 1 ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 flex items-center gap-2 text-base font-medium">
            Size{" "}
            <span className="rounded-(--chip-radius) border border-border-strong px-2 text-sm font-normal">
              Required
            </span>
          </legend>
          {item.variants.map((v) => (
            <label
              key={v.id}
              className={cn(
                "flex min-h-12 items-center justify-between gap-3 rounded-(--button-radius) border px-3 py-2",
                variantId === v.id
                  ? "border-restaurant-accent bg-primary-soft"
                  : "border-border-strong",
                !v.available && "opacity-50",
              )}
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name={`${id}-size`}
                  value={v.id}
                  checked={variantId === v.id}
                  disabled={!v.available || !orderable}
                  onChange={() => setVariantId(v.id)}
                  className="size-5 accent-(--color-restaurant-accent)"
                />
                {v.name}
                {!v.available ? <span className="text-sm text-text-muted">Sold out</span> : null}
              </span>
              <MoneyText paise={v.pricePaise} trimZeroDecimals />
            </label>
          ))}
        </fieldset>
      ) : variant ? (
        <p className="text-lg">
          <MoneyText paise={variant.pricePaise} trimZeroDecimals />
        </p>
      ) : null}

      {groups.map((g) => {
        const single = g.maxSelect === 1;
        const error = showErrors ? problem(g.id) : null;
        const required = g.minSelect >= 1;
        return (
          <fieldset
            key={g.id}
            className="flex flex-col gap-2"
            aria-describedby={`${id}-${g.id}-rule`}
          >
            <legend className="mb-1 flex flex-wrap items-center gap-2 text-base font-medium">
              {g.name}
              {required ? (
                <span className="rounded-(--chip-radius) border border-border-strong px-2 text-sm font-normal">
                  Required
                </span>
              ) : null}
            </legend>
            <p id={`${id}-${g.id}-rule`} className="text-sm text-text-muted">
              {describeSelection(g)}
            </p>
            {g.modifiers.map((mod) => {
              const on = picked[g.id]?.includes(mod.id) ?? false;
              return (
                <label
                  key={mod.id}
                  className={cn(
                    "flex min-h-12 items-center justify-between gap-3 rounded-(--button-radius) border px-3 py-2",
                    on ? "border-restaurant-accent bg-primary-soft" : "border-border-strong",
                    !mod.available && "opacity-50",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <input
                      type={single ? "radio" : "checkbox"}
                      name={`${id}-${g.id}`}
                      checked={on}
                      disabled={!mod.available || !orderable}
                      onChange={() => toggle(g.id, mod.id, single, g.maxSelect)}
                      className="size-5 accent-(--color-restaurant-accent)"
                    />
                    {mod.name}
                    {!mod.available ? (
                      <span className="text-sm text-text-muted">Sold out</span>
                    ) : null}
                  </span>
                  {mod.priceDeltaPaise > 0 ? (
                    <span className="text-text-muted">
                      + {formatInr(mod.priceDeltaPaise, { trimZeroDecimals: true })}
                    </span>
                  ) : null}
                </label>
              );
            })}
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </fieldset>
        );
      })}

      {orderable && !sold ? (
        <>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-note`} className="text-base font-medium">
              Special instructions
            </label>
            <textarea
              id={`${id}-note`}
              name="note"
              rows={2}
              maxLength={MAX_NOTE}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="For example, less spicy"
              className="w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 py-2 text-base"
            />
            <p className="text-right text-sm text-text-muted">
              {note.length} of {MAX_NOTE}
            </p>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4 pb-safe">
            <QtyStepper
              value={quantity}
              min={1}
              max={MAX_LINE_QUANTITY}
              onChange={setQuantity}
              itemName={item.name}
            />
            <Button
              size="lg"
              className="flex-1 bg-restaurant-accent text-restaurant-on-accent hover:opacity-90"
              onClick={() => {
                if (blocking || !variantId) {
                  setShowErrors(true);
                  return;
                }
                onAdd({ itemId: item.id, variantId, quantity, modifierIds: chosenIds, note });
                onDone();
              }}
            >
              Add to order · {formatInr(total, { trimZeroDecimals: true })}
            </Button>
          </div>
          {showErrors && blocking ? (
            <p role="alert" className="text-center text-sm text-danger">
              {blocking}
            </p>
          ) : null}
        </>
      ) : sold ? (
        <p
          role="status"
          className="rounded-(--card-radius) border border-border p-3 text-center text-text-muted"
        >
          This dish is sold out right now.
        </p>
      ) : null}
    </div>
  );
}
