"use client";

import * as React from "react";
import { useId, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Eye,
  EyeOff,
  FolderPlus,
  Plus,
  Settings2,
  UtensilsCrossed,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox, Switch } from "@/components/ui/checkbox";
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
import { DietaryMark } from "@/components/shared/dietary-mark";
import { MoneyText } from "@/components/shared/money-text";
import { EmptyState } from "@/components/shared/state-panels";
import { cn } from "@/lib/cn";
import type { CategoryView, ItemView, ScheduleView } from "@/modules/menu/client";
import { priceRange } from "@/modules/menu/client";
import {
  bulkItemsAction,
  categoryStatusAction,
  createCategoryAction,
  deleteCategoryAction,
  renameCategoryAction,
  reorderCategoriesAction,
  reorderItemsAction,
  soldOutAction,
} from "@/app/(staff)/app/(shell)/menu/actions";
import { ConfirmDelete } from "./confirm-delete";
import { ScheduleEditor } from "./schedule-editor";
import { MenuStatus, useMenuRun } from "./use-menu-run";

type Props = {
  /** Opens the hand-made menu view even when the menu is empty (the setup step's "add my menu manually"). */
  startManual?: boolean;
  categories: CategoryView[];
  items: ItemView[];
  schedules: ScheduleView[];
  selectedCategoryId: string | null;
  selectedItemId: string | null;
  /** Item ids that are sold out at the outlet being looked at. */
  soldOut: string[];
  thumbs: Record<string, string>;
  activeBranchId: string | null;
  perms: { manage: boolean; publish: boolean; availability: boolean };
  /** The editor for the selected dish (or a new one), already prepared on the server. */
  editor: React.ReactNode;
};

const href = (category: string | null, item?: string | null) => {
  const q = new URLSearchParams();
  if (category) q.set("category", category);
  if (item) q.set("item", item);
  const s = q.toString();
  return s ? `/app/menu?${s}` : "/app/menu";
};

/**
 * The menu builder (UX_3.1.1): categories and their dishes on the left, the editor on the right. On a phone the
 * editor takes the whole screen once a dish is chosen. The selection lives in the address, so a dish can be linked
 * to and the back button works.
 */
export function MenuBuilder(props: Props) {
  const { categories, selectedItemId } = props;
  const editorOpen = selectedItemId !== null;
  const top = categories.filter((c) => c.parentId === null);
  const [manual, setManual] = useState(props.startManual === true);

  // An empty menu starts with one way in: photos or a PDF. Adding dishes by hand is a choice the owner makes.
  if (categories.length === 0 && props.perms.manage && !manual) {
    return (
      <div className="mx-auto w-full max-w-2xl rounded-(--card-radius) border border-border bg-surface">
        <EmptyState
          icon={Camera}
          title="Add your menu from photos"
          body="Take photos of your menu or upload a PDF. We read every dish for you, and you check them before anything is added."
          action={
            <div className="flex flex-col items-center gap-3">
              <Button asChild size="lg">
                <Link href="/app/menu/import/photo">Upload photos or a PDF</Link>
              </Button>
              <Button variant="link" onClick={() => setManual(true)}>
                I want to add my menu manually
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <aside
        aria-label="Categories and dishes"
        className={cn("flex min-w-0 flex-col gap-3", editorOpen && "hidden lg:flex")}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Menu</h2>
          {props.perms.manage ? <AddCategoryDialog categories={top} /> : null}
        </div>
        {categories.length === 0 ? (
          <div className="rounded-(--card-radius) border border-border bg-surface">
            <EmptyState
              icon={UtensilsCrossed}
              title="Your menu is empty"
              body="Start with a category such as Starters or Mains, then add dishes."
              action={
                props.perms.manage ? (
                  <div className="flex flex-col items-center gap-3">
                    <AddCategoryDialog categories={top} primary />
                    <Button variant="link" onClick={() => setManual(false)}>
                      Upload photos or a PDF instead
                    </Button>
                  </div>
                ) : undefined
              }
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {top.map((cat, index) => (
              <CategoryBlock key={cat.id} category={cat} siblings={top} index={index} {...props} />
            ))}
          </ul>
        )}
        <MenuStatus />
      </aside>
      <section aria-label="Dish editor" className={cn("min-w-0", !editorOpen && "hidden lg:block")}>
        {editorOpen ? (
          <div className="rounded-(--card-radius) border border-border bg-surface p-4 md:p-6">
            {props.editor}
          </div>
        ) : (
          <div className="rounded-(--card-radius) border border-border bg-surface">
            <EmptyState
              icon={UtensilsCrossed}
              title="Choose a dish to edit"
              body={
                categories.length === 0
                  ? "Add a category first."
                  : "Pick a dish from the list, or add a new one."
              }
            />
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------- One category with its dishes ---------- */

function CategoryBlock({
  category,
  siblings,
  index,
  ...props
}: Props & { category: CategoryView; siblings: CategoryView[]; index: number }) {
  const { categories, items, selectedCategoryId, selectedItemId, soldOut, thumbs, perms } = props;
  const { run } = useMenuRun();
  const children = categories.filter((c) => c.parentId === category.id);
  const family = [category, ...children];
  const isOpen = family.some((c) => c.id === selectedCategoryId);
  const countOf = (c: CategoryView) => items.filter((i) => i.categoryId === c.id).length;
  const total = family.reduce((n, c) => n + countOf(c), 0);

  const moveCategory = (delta: -1 | 1) => {
    const ids = siblings.map((c) => c.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    void run(reorderCategoriesAction, { parentId: "", ids: JSON.stringify(ids) });
  };

  return (
    <li className="rounded-(--card-radius) border border-border bg-surface">
      <div className="flex items-center gap-1 pr-1">
        <Link
          href={href(category.id)}
          aria-current={selectedCategoryId === category.id ? "true" : undefined}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-(--card-radius) px-3 py-2 hover:bg-surface-sunken"
        >
          <span className="truncate font-medium">{category.name}</span>
          <span className="text-text-muted">({total})</span>
          {category.status === "draft" ? <Badge>Not published</Badge> : null}
        </Link>
        {perms.manage ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move ${category.name} up`}
              disabled={index === 0}
              onClick={() => moveCategory(-1)}
            >
              <ArrowUp aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Move ${category.name} down`}
              disabled={index === siblings.length - 1}
              onClick={() => moveCategory(1)}
            >
              <ArrowDown aria-hidden="true" />
            </Button>
          </>
        ) : null}
        <CategorySettings category={category} schedules={props.schedules} perms={perms} />
      </div>
      {isOpen ? (
        <div className="flex flex-col gap-3 border-t border-border p-2">
          {family.map((c) => (
            <div key={c.id} className="flex flex-col gap-1">
              {c.id !== category.id ? (
                <div className="flex items-center justify-between gap-2 px-2 pt-1">
                  <Link
                    href={href(c.id)}
                    className="font-medium underline-offset-4 hover:underline"
                  >
                    {c.name}
                  </Link>
                  <CategorySettings category={c} schedules={props.schedules} perms={perms} />
                </div>
              ) : null}
              <ItemRows
                category={c}
                items={items.filter((i) => i.categoryId === c.id)}
                selectedItemId={selectedItemId}
                soldOut={soldOut}
                thumbs={thumbs}
                perms={perms}
                activeBranchId={props.activeBranchId}
                allCategories={categories}
              />
            </div>
          ))}
          {perms.manage ? (
            <div className="flex flex-wrap gap-2 px-1">
              <Button asChild variant="outline" size="sm">
                <Link href={href(selectedCategoryId ?? category.id, "new")}>
                  <Plus aria-hidden="true" />
                  Add a dish
                </Link>
              </Button>
              {category.parentId === null ? (
                <AddCategoryDialog
                  categories={[category]}
                  parentOnly={category.id}
                  label="Add a subcategory"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function ItemRows({
  category,
  items,
  selectedItemId,
  soldOut,
  thumbs,
  perms,
  activeBranchId,
  allCategories,
}: {
  category: CategoryView;
  items: ItemView[];
  selectedItemId: string | null;
  soldOut: string[];
  thumbs: Record<string, string>;
  perms: Props["perms"];
  activeBranchId: string | null;
  allCategories: CategoryView[];
}) {
  const { run } = useMenuRun();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveOpen, setMoveOpen] = useState(false);
  const [target, setTarget] = useState(allCategories[0]?.id ?? "");
  const id = useId();
  const soldSet = new Set(soldOut);

  if (items.length === 0)
    return <p className="px-3 py-2 text-text-muted">No dishes in {category.name} yet.</p>;

  const ids = items.map((i) => i.id);
  const move = (index: number, delta: -1 | 1) => {
    const order = [...ids];
    const to = index + delta;
    if (to < 0 || to >= order.length) return;
    [order[index], order[to]] = [order[to] as string, order[index] as string];
    void run(reorderItemsAction, { categoryId: category.id, ids: JSON.stringify(order) });
  };
  const toggle = (itemId: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  const bulk = async (op: string, extra: Record<string, string> = {}) => {
    const r = await run(bulkItemsAction, {
      op,
      ids: JSON.stringify([...selected]),
      branchId: activeBranchId ?? "",
      ...extra,
    });
    if (r.status === "ok") setSelected(new Set());
  };

  return (
    <>
      {selected.size > 0 ? (
        <div
          role="region"
          aria-label="Actions for the chosen dishes"
          className="sticky top-14 z-10 flex flex-wrap items-center gap-2 rounded-(--card-radius) border border-primary bg-primary-soft p-2 md:top-0"
        >
          <span className="px-1 font-medium">{selected.size} chosen</span>
          {perms.availability && activeBranchId ? (
            <>
              <Button size="sm" variant="outline" onClick={() => void bulk("sold_out")}>
                Mark sold out
              </Button>
              <Button size="sm" variant="outline" onClick={() => void bulk("available")}>
                Mark available
              </Button>
            </>
          ) : null}
          {perms.publish ? (
            <>
              <Button size="sm" variant="outline" onClick={() => void bulk("hide")}>
                Hide
              </Button>
              <Button size="sm" variant="outline" onClick={() => void bulk("publish")}>
                Publish
              </Button>
            </>
          ) : null}
          {perms.manage ? (
            <Button size="sm" variant="outline" onClick={() => setMoveOpen(true)}>
              Move to category
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      ) : null}
      <ul className="flex flex-col">
        {items.map((item, index) => {
          const range = priceRange(item.variants.map((v) => v.pricePaise));
          const sold = soldSet.has(item.id);
          return (
            <li
              key={item.id}
              className={cn(
                "flex items-center gap-1 rounded-(--button-radius)",
                selectedItemId === item.id && "bg-primary-soft",
              )}
            >
              {perms.manage || perms.publish || perms.availability ? (
                <Checkbox
                  checked={selected.has(item.id)}
                  onCheckedChange={() => toggle(item.id)}
                  aria-label={`Choose ${item.name}`}
                />
              ) : null}
              <Link
                href={href(item.categoryId, item.id)}
                aria-current={selectedItemId === item.id ? "true" : undefined}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-(--button-radius) px-1 py-1.5 hover:bg-surface-sunken"
              >
                <span className="relative size-11 shrink-0 overflow-hidden rounded-(--button-radius) bg-surface-sunken">
                  {thumbs[item.id] ? (
                    <Image
                      src={thumbs[item.id] as string}
                      alt=""
                      fill
                      sizes="44px"
                      className="object-cover"
                    />
                  ) : null}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1.5">
                    <DietaryMark kind={item.dietaryMark} />
                    <span className="truncate font-medium">{item.name}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
                    {range ? (
                      range.min === range.max ? (
                        <MoneyText paise={range.min} trimZeroDecimals />
                      ) : (
                        <span>
                          <MoneyText paise={range.min} trimZeroDecimals /> to{" "}
                          <MoneyText paise={range.max} trimZeroDecimals />
                        </span>
                      )
                    ) : null}
                    {item.status === "draft" ? <span>Not published</span> : null}
                    {sold ? <span className="font-medium text-text">Sold out</span> : null}
                  </span>
                </span>
              </Link>
              {perms.availability && activeBranchId ? (
                <Switch
                  checked={!sold}
                  aria-label={`${item.name} is available`}
                  onCheckedChange={(on) =>
                    void run(soldOutAction, {
                      branchId: activeBranchId,
                      kind: "item",
                      id: item.id,
                      soldOut: !on,
                    })
                  }
                />
              ) : null}
              {perms.manage ? (
                <span className="hidden sm:flex">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${item.name} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Move ${item.name} down`}
                    disabled={index === items.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Move {selected.size} {selected.size === 1 ? "dish" : "dishes"}
            </DialogTitle>
            <DialogDescription>Choose the category they should go to.</DialogDescription>
          </DialogHeader>
          <Field label="Category" htmlFor={`${id}-target`}>
            <select
              id={`${id}-target`}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
            >
              {allCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId
                    ? `${allCategories.find((p) => p.id === c.parentId)?.name ?? ""} / ${c.name}`
                    : c.name}
                </option>
              ))}
            </select>
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                await bulk("move", { categoryId: target });
                setMoveOpen(false);
              }}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ---------- Category dialogs ---------- */

function AddCategoryDialog({
  categories,
  parentOnly,
  primary = false,
  label = "Add a category",
}: {
  categories: CategoryView[];
  parentOnly?: string;
  primary?: boolean;
  label?: string;
}) {
  const { run } = useMenuRun();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState(parentOnly ?? "");
  const [error, setError] = useState<string | undefined>();
  return (
    <>
      <Button variant={primary ? "primary" : "outline"} size="sm" onClick={() => setOpen(true)}>
        {parentOnly ? <FolderPlus aria-hidden="true" /> : <Plus aria-hidden="true" />}
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>For example Starters, Mains, Breads or Desserts.</DialogDescription>
          </DialogHeader>
          <Field label="Name" htmlFor={`${id}-name`} error={error}>
            <Input
              id={`${id}-name`}
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={error ? true : undefined}
            />
          </Field>
          {!parentOnly && categories.length > 0 ? (
            <Field
              label="Put it inside"
              htmlFor={`${id}-parent`}
              hint="Leave as it is for a main category."
            >
              <select
                id={`${id}-parent`}
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
              >
                <option value="">Nothing, a main category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={async () => {
                setError(undefined);
                const r = await run(createCategoryAction, { name, parentId });
                if (r.status === "error") {
                  setError(r.fields?.["name"]?.[0] ?? r.message);
                  return;
                }
                setOpen(false);
                setName("");
                if (r.status === "ok" && r.data && typeof r.data === "object" && "id" in r.data)
                  router.push(href(String(r.data.id)));
              }}
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CategorySettings({
  category,
  schedules,
  perms,
}: {
  category: CategoryView;
  schedules: ScheduleView[];
  perms: Props["perms"];
}) {
  const { run } = useMenuRun();
  const pathname = usePathname();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string | undefined>();
  const windows = schedules.find((s) => s.categoryId === category.id)?.windows ?? [];
  const published = category.status === "published";
  if (!perms.manage && !perms.publish) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Settings for ${category.name}`}
        onClick={() => setOpen(true)}
      >
        <Settings2 aria-hidden="true" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{category.name}</DialogTitle>
            <DialogDescription>
              Rename it, choose when guests can see it, or remove it.
            </DialogDescription>
          </DialogHeader>
          {perms.manage ? (
            <form
              className="flex flex-col gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(undefined);
                const r = await run(renameCategoryAction, { categoryId: category.id, name });
                if (r.status === "error") setError(r.fields?.["name"]?.[0] ?? r.message);
              }}
            >
              <Field label="Name" htmlFor={`${id}-name`} error={error}>
                <Input
                  id={`${id}-name`}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={error ? true : undefined}
                />
              </Field>
              <div>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  disabled={name.trim() === category.name}
                >
                  Rename
                </Button>
              </div>
            </form>
          ) : null}
          {perms.publish ? (
            <div className="flex items-center justify-between gap-3 rounded-(--card-radius) border border-border p-3">
              <div>
                <p className="font-medium">{published ? "Published" : "Not published"}</p>
                <p className="text-sm text-text-muted">
                  {published ? "Guests can see this category." : "Only your team can see it."}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  void run(categoryStatusAction, {
                    categoryId: category.id,
                    status: published ? "draft" : "published",
                  })
                }
              >
                {published ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                {published ? "Hide" : "Publish"}
              </Button>
            </div>
          ) : null}
          <ScheduleEditor
            target={{ categoryId: category.id }}
            windows={windows}
            canManage={perms.manage}
            label={category.name}
          />
          {perms.manage ? (
            <DialogFooter className="sm:justify-start">
              <ConfirmDelete
                label="Delete category"
                prompt={`Delete ${category.name}? It must be empty first. This cannot be undone.`}
                confirmLabel="Delete category"
                onConfirm={async () => {
                  const r = await run(deleteCategoryAction, { categoryId: category.id });
                  if (r.status === "ok") {
                    setOpen(false);
                    router.push(pathname);
                  }
                }}
              />
            </DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
