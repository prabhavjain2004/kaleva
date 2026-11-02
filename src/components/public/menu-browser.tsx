"use client";

import { useT } from "@/components/public/locale-context";
import * as React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { cn } from "@/lib/cn";
import type { PublicMenu } from "@/modules/publicsite/client";
import { MenuImage } from "./menu-image";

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
  const t = useT();
  const [query, setQuery] = useState("");
  const [vegOnly, setVegOnly] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const chipRail = useRef<HTMLElement | null>(null);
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

  // The chip of the category on screen is highlighted, and the chip rail follows it.
  useEffect(() => {
    if (sections.length < 2) return;
    const targets = sections
      .map((s) => document.getElementById(`${id}-cat-${s.category.id}`))
      .filter((el): el is HTMLElement => el !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (seen) setActiveCategory(seen.target.id.replace(`${id}-cat-`, ""));
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    for (const el of targets) observer.observe(el);
    return () => observer.disconnect();
  }, [sections, id]);

  useEffect(() => {
    const rail = chipRail.current;
    if (!rail || !activeCategory) return;
    const chip = rail.querySelector<HTMLElement>(`[data-cat="${activeCategory}"]`);
    if (!chip) return;
    rail.scrollTo({
      left: chip.offsetLeft - (rail.clientWidth - chip.clientWidth) / 2,
      behavior: "smooth",
    });
  }, [activeCategory]);

  return (
    <div className="@container flex flex-col">
      {famous.length > 0 && query.trim() === "" ? (
        <section aria-labelledby={`${id}-famous`} className="flex flex-col gap-3 pt-6">
          <h2
            id={`${id}-famous`}
            className="px-4 text-xl font-semibold"
            style={{ fontFamily: "var(--font-restaurant-heading)" }}
          >
            Famous here
          </h2>
          <ul
            className="flex scroll-px-4 snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2[scrollbar-width:none] @4xl:flex-wrap @4xl:overflow-visible [&::-webkit-scrollbar]:hidden"
            tabIndex={0}
            aria-label="Famous dishes, scroll sideways"
          >
            {famous.map((item) => {
              const m = media(item);
              const price = fromPrice(item);
              const sold = item.soldOut || item.variants.every((v) => !v.available);
              const quick = canOrder && !sold && onQuickAdd && !hasChoices(item);
              return (
                <li key={item.id} className="relative w-44 shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => onSelectItem(item)}
                    className="flex w-full flex-col overflow-hidden rounded-2xl border border-border bg-surface text-left shadow-sm transition-transform duration-(--duration-fast) active:scale-[0.98]"
                  >
                    <span className="relative block aspect-[4/3] overflow-hidden bg-primary-soft">
                      {m ? (
                        <MenuImage
                          src={m.url}
                          sizes="176px"
                          className={cn(sold && "grayscale")}
                        />
                      ) : null}
                      <span className="absolute top-2 left-2 rounded-md bg-surface p-0.5 shadow-sm">
                        <DietaryMark kind={item.dietaryMark} className="size-4" />
                      </span>
                    </span>
                    <span className="flex flex-col gap-0.5 p-3 pb-3.5">
                      <span className="line-clamp-2 min-h-10 text-base leading-5 font-semibold">
                        {item.name}
                      </span>
                      {price ? (
                        <MoneyText
                          paise={price.low}
                          trimZeroDecimals
                          className="font-sans text-sm font-semibold text-text-muted"
                        />
                      ) : null}
                    </span>
                  </button>
                  {quick ? (
                    <button
                      type="button"
                      onClick={() => onQuickAdd(item)}
                      aria-label={`Add ${item.name}`}
                      className="absolute right-2 bottom-2 inline-flex size-11 items-center justify-center rounded-full bg-restaurant-accent text-restaurant-on-accent shadow-float transition-transform duration-(--duration-fast) active:scale-90"
                    >
                      <Plus className="size-5" aria-hidden="true" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <div className="sticky top-0 z-10 mt-4 flex flex-col gap-2.5 border-b border-border bg-bg/95 px-4 pt-3 pb-3 backdrop-blur supports-[backdrop-filter]:bg-bg/85">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-text-muted"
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
              className="h-12 w-full rounded-full border border-border bg-surface pr-10 pl-10 text-base text-text shadow-sm placeholder:text-text-muted focus:border-restaurant-accent [&::-webkit-search-cancel-button]:hidden"
            />
            {query !== "" ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute top-1/2 right-1 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-text-muted"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            aria-pressed={vegOnly}
            onClick={() => setVegOnly((v) => !v)}
            className={cn(
              "inline-flex h-12 shrink-0 items-center gap-2 rounded-full border px-4 text-base font-medium shadow-sm transition-colors duration-(--duration-fast)",
              vegOnly
                ? "border-success bg-surface text-text ring-2 ring-success"
                : "border-border bg-surface text-text",
            )}
          >
            <DietaryMark kind="veg" className="size-5" />
            Veg
          </button>
        </div>
        {sections.length > 1 ? (
          <nav
            ref={chipRail}
            aria-label="Categories"
            className="relative -mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] @4xl:flex-wrap @4xl:overflow-visible [&::-webkit-scrollbar]:hidden"
          >
            {sections.map((s) => {
              const active = s.category.id === activeCategory;
              return (
                <a
                  key={s.category.id}
                  data-cat={s.category.id}
                  href={`#${id}-cat-${s.category.id}`}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center rounded-full border px-4 text-base font-medium transition-colors duration-(--duration-fast)",
                    active
                      ? "border-restaurant-accent bg-restaurant-accent text-restaurant-on-accent"
                      : "border-border bg-surface text-text",
                  )}
                >
                  {s.category.name}
                </a>
              );
            })}
          </nav>
        ) : null}
      </div>

      <div className="flex flex-col gap-9 px-4 pt-6 pb-8">
        {sections.length === 0 ? (
          <div role="status" className="flex flex-col items-center gap-3 py-12 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-primary-soft text-text-muted">
              <SlidersHorizontal className="size-6" aria-hidden="true" />
            </span>
            <p className="max-w-xs text-text-muted">
              {menu.items.length === 0
                ? "The menu is being set up. Check back soon."
                : "No dishes match. Try another word or turn off the veg filter."}
            </p>
          </div>
        ) : null}
        {sections.map(({ category, groups, count }) => (
          <section
            key={category.id}
            id={`${id}-cat-${category.id}`}
            aria-labelledby={`${id}-h-${category.id}`}
            className="flex scroll-mt-40 flex-col gap-3 @4xl:scroll-mt-56"
          >
            <div className="flex items-baseline justify-between gap-3">
              <h2
                id={`${id}-h-${category.id}`}
                className="text-2xl font-semibold"
                style={{ fontFamily: "var(--font-restaurant-heading)" }}
              >
                {category.name}
              </h2>
              <span className="text-sm text-text-muted">
                {count} {count === 1 ? "dish" : "dishes"}
              </span>
            </div>
            {groups.map(({ cat, items }) => (
              <div key={cat.id} className="flex flex-col gap-3">
                {cat.id !== category.id ? (
                  <h3 className="mt-1 text-base font-semibold text-text-muted">{cat.name}</h3>
                ) : null}
                <ul className="grid gap-3 @4xl:grid-cols-2">
                  {items.map((item) => {
                    const m = media(item);
                    const price = fromPrice(item);
                    const sold = item.soldOut || item.variants.every((v) => !v.available);
                    const inCart = quantities[item.id] ?? 0;
                    const quick = canOrder && !sold && onQuickAdd && !hasChoices(item);
                    const choose = canOrder && !sold && !quick;
                    return (
                      <li
                        key={item.id}
                        className={cn(
                          "animate-rise flex gap-3 rounded-2xl border bg-surface p-3 shadow-sm",
                          inCart > 0 ? "border-restaurant-accent" : "border-border",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className={cn(
                            "flex min-w-0 flex-1 flex-col items-start gap-1.5 py-0.5 text-left",
                            sold && "opacity-60",
                          )}
                          aria-label={`${item.name}${sold ? ", sold out" : ""}. See details`}
                        >
                          <span className="flex items-start gap-2">
                            <DietaryMark kind={item.dietaryMark} className="mt-[3px] size-[18px]" />
                            <span className="text-lg leading-6 font-semibold">{item.name}</span>
                          </span>
                          {/* A hint, not a promise, and nothing at all for a dish with no time (issue #78). */}
                          {item.prepMinutes ? (
                            <span className="text-sm text-text-muted">{t("menu.aboutMinutes", { minutes: item.prepMinutes })}</span>
                          ) : null}
                          {price ? (
                            <span className="text-base font-semibold">
                              {price.many ? (
                                <span className="font-normal text-text-muted">From </span>
                              ) : null}
                              <MoneyText paise={price.low} trimZeroDecimals className="font-sans" />
                            </span>
                          ) : null}
                          {item.description ? (
                            <span className="line-clamp-2 text-sm leading-5 text-text-muted">
                              {item.description}
                            </span>
                          ) : null}
                          {sold || inCart > 0 ? (
                            <span className="flex flex-wrap items-center gap-2">
                              {sold ? <Badge tone="warning">Sold out</Badge> : null}
                              {inCart > 0 ? (
                                <Badge tone="primary">{inCart} in your order</Badge>
                              ) : null}
                            </span>
                          ) : null}
                        </button>
                        <div
                          className={cn(
                            "flex shrink-0 flex-col items-center",
                            m ? "w-28" : "justify-end",
                          )}
                        >
                          {m ? (
                            <span className="relative block aspect-square w-full overflow-hidden rounded-xl bg-primary-soft">
                              <MenuImage
                                src={m.url}
                                sizes="112px"
                                className={cn(sold && "grayscale")}
                              />
                            </span>
                          ) : null}
                          {quick || choose ? (
                            <button
                              type="button"
                              onClick={() => (quick ? onQuickAdd(item) : onSelectItem(item))}
                              aria-label={quick ? `Add ${item.name}` : `Choose options for ${item.name}`}
                              className={cn(
                                "inline-flex h-11 min-w-24 items-center justify-center gap-1 rounded-full border-2 border-surface bg-restaurant-accent px-4 text-base font-semibold text-restaurant-on-accent shadow-float transition-transform duration-(--duration-fast) active:scale-95",
                                m && "relative -mt-5",
                              )}
                            >
                              {quick ? <Plus className="size-4" aria-hidden="true" /> : null}
                              {quick ? "Add" : "Choose"}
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
