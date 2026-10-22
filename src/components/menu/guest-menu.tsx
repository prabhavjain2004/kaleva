import * as React from "react";
import Image from "next/image";
import { Badge } from "@/components/ui/badge";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { cn } from "@/lib/cn";
import type { EffectiveCategory, EffectiveItem, EffectiveMenu } from "@/modules/menu";

type Media = Record<string, { url: string; width: number; height: number }>;

function fromPrice(item: EffectiveItem): { low: number; many: boolean } | null {
  const prices = item.variants.map((v) => v.pricePaise);
  if (prices.length === 0) return null;
  return { low: Math.min(...prices), many: new Set(prices).size > 1 };
}

/**
 * The menu as a guest reads it (UX_3.4.1): categories as headings, dishes as rows with the dietary mark beside the
 * name, a price, and a photo when there is one. The staff preview shows the same view and adds small notes on what
 * guests would not see. Server component: it only draws what it is given.
 */
export function GuestMenu({
  menu,
  media,
  staffNotes = false,
  compact = false,
}: {
  menu: EffectiveMenu;
  media: Media;
  /** In the staff preview, flag dishes that guests would not see and say why. */
  staffNotes?: boolean;
  compact?: boolean;
}) {
  const top = menu.categories.filter((c) => c.parentId === null);
  const itemsOf = (c: EffectiveCategory) => menu.items.filter((i) => i.categoryId === c.id);
  const sections = top
    .map((c) => ({
      category: c,
      groups: [c, ...menu.categories.filter((s) => s.parentId === c.id)]
        .map((cat) => ({ cat, items: itemsOf(cat) }))
        .filter((g) => g.items.length > 0),
    }))
    .filter((s) => s.groups.length > 0);

  if (sections.length === 0) {
    return <p className="p-4 text-center text-text-muted">No dishes to show yet.</p>;
  }
  return (
    <div className={cn("flex flex-col", compact ? "gap-4 p-3" : "gap-6 p-4")}>
      {sections.map(({ category, groups }) => (
        <section
          key={category.id}
          aria-labelledby={`cat-${category.id}`}
          className="flex flex-col gap-2"
        >
          <h3 id={`cat-${category.id}`} className="text-lg font-semibold">
            {category.name}
            {staffNotes && !category.published ? (
              <Badge className="ml-2 align-middle">Not published</Badge>
            ) : null}
            {staffNotes && category.published && !category.inSchedule ? (
              <Badge className="ml-2 align-middle">Not served now</Badge>
            ) : null}
          </h3>
          {groups.map(({ cat, items }) => (
            <div key={cat.id} className="flex flex-col">
              {cat.id !== category.id ? (
                <h4 className="mt-1 font-medium text-text-muted">{cat.name}</h4>
              ) : null}
              <ul className="divide-y divide-border">
                {items.map((item) => (
                  <GuestItem key={item.id} item={item} media={media} staffNotes={staffNotes} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function GuestItem({
  item,
  media,
  staffNotes,
}: {
  item: EffectiveItem;
  media: Media;
  staffNotes: boolean;
}) {
  const price = fromPrice(item);
  const image = item.imageAssetId ? media[item.imageAssetId] : undefined;
  const notes: string[] = [];
  if (staffNotes) {
    if (item.status === "draft") notes.push("Not published");
    if (item.hidden) notes.push("Hidden at this outlet");
    if (!item.inSchedule) notes.push("Not served now");
  }
  const dim = staffNotes && notes.length > 0;
  return (
    <li className={cn("flex gap-3 py-3", dim && "opacity-70")}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start gap-1.5">
          <DietaryMark kind={item.dietaryMark} className="mt-0.5" />
          <span className="font-medium">{item.name}</span>
        </div>
        {item.description ? (
          <p className="line-clamp-2 text-sm text-text-muted">{item.description}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {price ? (
            <span className="text-sm">
              {price.many ? "From " : ""}
              <MoneyText paise={price.low} trimZeroDecimals />
            </span>
          ) : null}
          {item.soldOut ? <Badge tone="warning">Sold out</Badge> : null}
          {notes.map((n) => (
            <Badge key={n}>{n}</Badge>
          ))}
        </div>
      </div>
      {image ? (
        <div className="relative size-20 shrink-0 overflow-hidden rounded-(--card-radius) bg-surface-sunken">
          <Image
            src={image.url}
            alt={item.name}
            fill
            sizes="80px"
            className={cn("object-cover", item.soldOut && "grayscale")}
          />
        </div>
      ) : null}
    </li>
  );
}
