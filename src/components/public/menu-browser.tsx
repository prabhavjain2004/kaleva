"use client";

import * as React from "react";
import { useId, useMemo, useState } from "react";
import Image from "next/image";
import { Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/checkbox";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { cn } from "@/lib/cn";
import type { PublicMenu } from "@/modules/publicsite/client";

type Item = PublicMenu["items"][number];

/** A dish with a real choice (sizes, extras) opens the sheet; a plain dish can be added with one tap. */
export function hasChoices(item: Item): boolean {
  return item.variants.length > 1 || item.modifierGroups.length > 0;
}

function fromPrice(item: Item): { low: number; many: boolean } | null {
  const available = item.variants.filter((v) => v.available);
  const pool = available.length > 0 ? available : item.variants;
  if (pool.length === 0) return null;
  const prices = pool.map((v) => v.pricePaise);
  return { low: Math.min(...prices), many: new Set(prices).size > 1 };
}

/**
 * The menu as a guest reads it (UX_4.3.1). Search, a vegetarian-only filter, category chips that follow the scroll, the owner's
 * "Famous here" row, and the dishes. In order mode each dish also shows how many are in the cart and a quick add for plain dishes.
 * The same component serves the public page (`view`) and the table menu (`order`), so a guest sees one menu in both places
 * (Tech_4.3.2).
 */
export function MenuBrowser({
  menu,
  mode,
  onSelectItem,
  onQuickAdd,
  quantities = {},
  ordersOpen = true,
}: {
  menu: PublicMenu;
  mode: "view" | "order";
  onSelectItem: (item: Item) => void;
  onQuickAdd?: (item: Item) => void;
  /** Dish id to how many are in the cart. */
  quantities?: Record<string, number>;
  /** False when ordering is closed: the menu is still readable, the add buttons are hidden (UX_4.4.2). */
  ordersOpen?: boolean;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const canOrder = mode === "order" && ordersOpen;

  const { sections, famous } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (i: Item) =>
      (!vegOnly || i.dietaryMark === "veg") &&
      (q === "" ||
        i.name.toLowerCase().includes(q) ||
        (i.description ?? "").toLowerCase().includes(q));
    const byCategory = Map.groupBy(menu.items.filter(matches), (i) => i.categoryId);
    const top = menu.categories.filter((c) => c.parentId === null);
    const built = top
      .map((c) => {
        const family = [c, ...menu.categories.filter((s) => s.parentId === c.id)];
        const groups = family
          .map((cat) => ({ cat, items: byCategory.get(cat.id) ?? [] }))
          .filter((g) => g.items.length > 0);
        return { category: c, groups, count: groups.reduce((n, g) => n + g.items.length, 0) };
      })
      .filter((s) => s.count > 0);
    const featured = menu.featuredIds
      .map((fid) => menu.items.find((i) => i.id === fid))
      .filter((i): i is Item => !!i && matches(i));
    return { sections: built, famous: featured };
  }, [menu, query, vegOnly]);

  const media = (item: Item) => (item.imageAssetId ? menu.media[item.imageAssetId] : undefined);

  return (
    <div className="@container flex flex-col">
      {famous.length > 0 && query.trim() === "" ? (
        <section aria-labelledby={`${id}-famous`} className="flex flex-col gap-3 px-4 pt-4">
          <h2
            id={`${id}-famous`}
            className="text-xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            Famous here
          </h2>
          <ul
            className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] @4xl:flex-wrap @4xl:overflow-visible [&::-webkit-scrollbar]:hidden"
            tabIndex={0}
            aria-label="Famous dishes, scroll sideways"
          >
            {famous.map((item) => {
              const m = media(item);
              const price = fromPrice(item);
              return (
                <li key={item.id} className="w-40 shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="flex w-full flex-col gap-2 rounded-(--card-radius) border border-border bg-surface p-2 text-left"
                  >
                    <span className="relative block aspect-[4/3] overflow-hidden rounded-(--button-radius) bg-surface-sunken">
                      {m ? (
                        <Image src={m.url} alt="" fill sizes="160px" className="object-cover" />
                      ) : null}
                    </span>
                    <span className="flex items-start gap-1.5">
                      <DietaryMark kind={item.dietaryMark} className="mt-0.5" />
                      <span className="line-clamp-2 text-base font-medium">{item.name}</span>
                    </span>
                    {price ? (
                      <MoneyText
                        paise={price.low}
                        trimZeroDecimals
                        className="text-sm text-text-muted"
                      />
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-border bg-bg px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-muted"
              aria-hidden="true"
            />
            <label htmlFor={`${id}-search`} className="sr-only">
              Search the menu
            </label>
            <input
              id={`${id}-search`}
              type="search"
              name="search"
              autoComplete="off"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the menu"
              className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface pr-3 pl-9 text-base text-text placeholder:text-text-muted"
            />
          </div>
          <div className="flex shrink-0 items-center">
            <Switch id={`${id}-veg`} checked={vegOnly} onCheckedChange={setVegOnly} />
            <label htmlFor={`${id}-veg`} className="flex items-center gap-1.5 text-base">
              <DietaryMark kind="veg" />
              Veg
            </label>
          </div>
        </div>
        {sections.length > 1 ? (
          <nav aria-label="Categories" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] @4xl:flex-wrap @4xl:overflow-visible [&::-webkit-scrollbar]:hidden">
            {sections.map((s) => (
              <a
                key={s.category.id}
                href={`#${id}-cat-${s.category.id}`}
                className="inline-flex min-h-11 shrink-0 items-center rounded-(--chip-radius) border border-border-strong bg-surface px-4 text-base"
              >
                {s.category.name}
              </a>
            ))}
          </nav>
        ) : null}
      </div>

      <div className="flex flex-col gap-8 px-4 py-6">
        {sections.length === 0 ? (
          <p role="status" className="py-8 text-center text-text-muted">
            {menu.items.length === 0
              ? "The menu is being set up. Check back soon."
              : "No dishes match. Try another word or turn off the veg filter."}
          </p>
        ) : null}
        {sections.map(({ category, groups }) => (
          <section
            key={category.id}
            id={`${id}-cat-${category.id}`}
            aria-labelledby={`${id}-h-${category.id}`}
            className="flex scroll-mt-40 flex-col gap-2 @4xl:scroll-mt-56"
          >
            <h2
              id={`${id}-h-${category.id}`}
              className="text-xl font-semibold"
              style={{ fontFamily: "var(--font-restaurant-heading)" }}
            >
              {category.name}
            </h2>
            {groups.map(({ cat, items }) => (
              <div key={cat.id} className="flex flex-col">
                {cat.id !== category.id ? (
                  <h3 className="mt-2 text-base font-medium text-text-muted">{cat.name}</h3>
                ) : null}
                <ul className="grid @4xl:grid-cols-2 @4xl:gap-x-10">
                  {items.map((item) => {
                    const m = media(item);
                    const price = fromPrice(item);
                    const sold = item.soldOut || item.variants.every((v) => !v.available);
                    const inCart = quantities[item.id] ?? 0;
                    return (
                      <li key={item.id} className="flex gap-3 border-b border-border py-4">
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className={cn(
                            "flex min-w-0 flex-1 flex-col items-start gap-1 text-left",
                            sold && "opacity-60",
                          )}
                          aria-label={`${item.name}${sold ? ", sold out" : ""}. See details`}
                        >
                          <span className="flex items-start gap-1.5">
                            <DietaryMark kind={item.dietaryMark} className="mt-0.5" />
                            <span className="text-lg font-medium">{item.name}</span>
                          </span>
                          {item.description ? (
                            <span className="line-clamp-2 text-base text-text-muted">
                              {item.description}
                            </span>
                          ) : null}
                          <span className="flex flex-wrap items-center gap-2">
                            {price ? (
                              <span className="text-base">
                                {price.many ? "From " : ""}
                                <MoneyText paise={price.low} trimZeroDecimals />
                              </span>
                            ) : null}
                            {sold ? <Badge tone="warning">Sold out</Badge> : null}
                            {inCart > 0 ? (
                              <Badge tone="primary">{inCart} in your order</Badge>
                            ) : null}
                          </span>
                        </button>
                        <div className="flex shrink-0 flex-col items-end justify-between gap-2">
                          {m ? (
                            <span className="relative block size-24 overflow-hidden rounded-(--card-radius) bg-surface-sunken">
                              <Image
                                src={m.url}
                                alt=""
                                fill
                                sizes="96px"
                                className={cn("object-cover", sold && "grayscale")}
                              />
                            </span>
                          ) : null}
                          {canOrder && !sold && onQuickAdd && !hasChoices(item) ? (
                            <button
                              type="button"
                              onClick={() => onQuickAdd(item)}
                              aria-label={`Add ${item.name}`}
                              className="inline-flex min-h-11 items-center gap-1 rounded-(--button-radius) bg-restaurant-accent px-4 text-base font-medium text-restaurant-on-accent"
                            >
                              <Plus className="size-4" aria-hidden="true" />
                              Add
                            </button>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
