"use client";

import * as React from "react";
import { useId, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DietaryMark } from "@/components/shared/dietary-mark";
import type { FieldErrors } from "@/lib/errors";
import { cn } from "@/lib/cn";
import { describeSelection, MAX_VARIANTS } from "@/modules/menu/client";
import type { CategoryView, GroupView, ItemView } from "@/modules/menu/client";
import {
  attachGroupAction,
  deleteItemAction,
  detachGroupAction,
  duplicateItemAction,
  itemStatusAction,
  reorderItemGroupsAction,
  saveItemAction,
  soldOutAction,
} from "@/app/(staff)/app/(shell)/menu/actions";
import { GroupEditorDialog, type EditableGroup } from "./group-editor";
import { HistoryDrawer } from "./history-drawer";
import { ImageUploader } from "./image-uploader";
import { MoneyInput } from "./money-input";
import { OutletsTab, type OutletRow } from "./outlets-tab";
import { ScheduleEditor } from "./schedule-editor";
import { useMenuRun } from "./use-menu-run";

export type EditorProps = {
  /** Null starts a new dish. */
  item: ItemView | null;
  defaultCategoryId: string;
  categories: CategoryView[];
  groups: GroupView[];
  taxRateNames: string[];
  /** Offered only when the outlet has more than one kitchen counter (UX_3.1.2). */
  counters: { key: string; name: string }[];
  image: { id: string; url: string } | null;
  schedule: { days: number[]; startMinute: number; endMinute: number }[];
  /** The outlet the screen is looking at, for the sold-out switch. */
  outlet: { id: string; name: string } | null;
  soldOutHere: boolean;
  /** Present in multi-outlet mode. */
  outlets: OutletRow[] | null;
  perms: { manage: boolean; publish: boolean; availability: boolean };
  backHref: string;
};

type Size = { key: string; id?: string; name: string; price: number | null; available: boolean };
let counter = 0;
const nextKey = () => `size-${(counter += 1)}`;

const MARKS = [
  ["veg", "Veg"],
  ["non_veg", "Non-veg"],
  ["egg", "Egg"],
] as const;

export function ItemEditor(props: EditorProps) {
  const { item, perms } = props;
  const { run } = useMenuRun();
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();

  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [mark, setMark] = useState<"veg" | "non_veg" | "egg" | "">(item?.dietaryMark ?? "");
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? props.defaultCategoryId);
  const [taxRateName, setTaxRateName] = useState(item?.taxRateName ?? props.taxRateNames[0] ?? "");
  const [stationKey, setStationKey] = useState(item?.stationKey ?? "kitchen");
  const [spice, setSpice] = useState<string>(
    item?.spiceLevel === null || item?.spiceLevel === undefined ? "" : String(item.spiceLevel),
  );
  const [allergens, setAllergens] = useState(item?.allergens ?? "");
  const [prep, setPrep] = useState(
    item?.prepMinutes === null || item?.prepMinutes === undefined ? "" : String(item.prepMinutes),
  );
  const [image, setImage] = useState<{ id: string; url: string } | null>(props.image);
  const [sizes, setSizes] = useState<Size[]>(
    item
      ? item.variants.map((v) => ({
          key: nextKey(),
          id: v.id,
          name: v.name,
          price: v.pricePaise,
          available: v.available,
        }))
      : [{ key: nextKey(), name: "Regular", price: null, available: true }],
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [groupDialog, setGroupDialog] = useState<{ group: EditableGroup | null } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const err = (key: string) => errors[key]?.[0];
  const published = item?.status === "published";
  const attached = (item?.groupIds ?? []).flatMap((gid) =>
    props.groups.filter((g) => g.id === gid),
  );
  const available = props.groups.filter((g) => !(item?.groupIds ?? []).includes(g.id));
  const readOnly = !perms.manage;

  const save = async () => {
    setErrors({});
    setMessage(null);
    if (published) {
      const blank = sizes.findIndex((s) => s.price === null || s.price <= 0);
      if (blank >= 0) {
        setErrors({
          [`variants.${blank}.pricePaise`]: ["Add a price. A published dish needs one."],
        });
        return;
      }
    }
    setSaving(true);
    const payload = {
      categoryId,
      name,
      description: description.trim() || null,
      dietaryMark: mark || undefined,
      spiceLevel: spice === "" ? null : Number(spice),
      allergens: allergens.trim() || null,
      prepMinutes: prep === "" ? null : Number(prep),
      taxRateName,
      stationKey,
      imageAssetId: image?.id ?? null,
      variants: sizes.map((s) => ({
        ...(s.id ? { id: s.id } : {}),
        name: s.name,
        pricePaise: s.price ?? 0,
        available: s.available,
      })),
    };
    const result = await run(saveItemAction, {
      itemId: item?.id,
      payload: JSON.stringify(payload),
    });
    setSaving(false);
    if (result.status === "error") {
      setErrors(result.fields ?? {});
      setMessage(result.message);
      return;
    }
    if (
      !item &&
      result.status === "ok" &&
      result.data &&
      typeof result.data === "object" &&
      "id" in result.data
    ) {
      router.replace(
        `${pathname}?${new URLSearchParams({ category: categoryId, item: String(result.data.id) })}`,
      );
    }
  };

  const move = async (index: number, delta: -1 | 1) => {
    if (!item) return;
    const ids = attached.map((g) => g.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
    await run(reorderItemGroupsAction, { itemId: item.id, ids: JSON.stringify(ids) });
  };

  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <Button asChild variant="ghost" size="sm" className="lg:hidden">
          <a href={props.backHref}>
            <ChevronLeft aria-hidden="true" />
            Menu
          </a>
        </Button>
        <h2 className="truncate text-xl font-semibold">{item ? item.name : "New dish"}</h2>
        {item ? (
          <Badge tone={published ? "success" : "neutral"}>
            {published ? "Published" : "Not published"}
          </Badge>
        ) : null}
      </div>
      {item ? (
        <div className="flex items-center gap-2">
          <HistoryDrawer entityId={item.id} />
          {perms.manage ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions for this dish">
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={async () => {
                    const r = await run(duplicateItemAction, { itemId: item.id });
                    if (
                      r.status === "ok" &&
                      r.data &&
                      typeof r.data === "object" &&
                      "id" in r.data
                    ) {
                      router.push(
                        `${pathname}?${new URLSearchParams({ category: item.categoryId, item: String(r.data.id) })}`,
                      );
                    }
                  }}
                >
                  <Copy className="size-4" aria-hidden="true" />
                  Duplicate
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-danger" onSelect={() => setConfirmDelete(true)}>
                  <Trash2 className="size-4" aria-hidden="true" />
                  Delete dish
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  const details = (
    <div className="flex flex-col gap-6">
      {message ? <Alert tone="danger">{message}</Alert> : null}
      {readOnly ? (
        <Alert tone="info">
          You can see this dish but not change it. Ask an Admin to update your access level.
        </Alert>
      ) : null}

      <section aria-label="Photo" className="max-w-sm">
        <ImageUploader
          value={image}
          onChange={(img) => setImage(img)}
          purpose="menu"
          shape="dish"
          noun="dish photo"
          disabled={readOnly}
        />
        {err("imageAssetId") || err("image") ? (
          <p role="alert" className="mt-1 text-sm text-danger">
            {err("imageAssetId") ?? err("image")}
          </p>
        ) : null}
      </section>

      <Field label="Name" htmlFor={`${id}-name`} error={err("name")}>
        <Input
          id={`${id}-name`}
          value={name}
          maxLength={120}
          disabled={readOnly}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={err("name") ? true : undefined}
          placeholder="For example Paneer Tikka"
        />
      </Field>
      <Field
        label="Description"
        htmlFor={`${id}-desc`}
        hint="A line or two that helps a guest choose."
        error={err("description")}
      >
        <Textarea
          id={`${id}-desc`}
          value={description}
          maxLength={500}
          rows={3}
          disabled={readOnly}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>

      <fieldset
        className="flex flex-col gap-2"
        aria-describedby={err("dietaryMark") ? `${id}-mark-error` : undefined}
      >
        <legend className="text-base font-medium">Veg or non-veg</legend>
        <div role="radiogroup" aria-label="Veg or non-veg" className="grid grid-cols-3 gap-2">
          {MARKS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mark === value}
              disabled={readOnly}
              onClick={() => setMark(value)}
              className={cn(
                "flex min-h-11 items-center justify-center gap-2 rounded-(--button-radius) border px-3 text-base font-medium",
                mark === value
                  ? "border-primary bg-primary-soft text-primary"
                  : "border-border-strong bg-surface text-text",
              )}
            >
              <span aria-hidden="true">
                <DietaryMark kind={value} />
              </span>
              {label}
            </button>
          ))}
        </div>
        {err("dietaryMark") ? (
          <p id={`${id}-mark-error`} role="alert" className="text-sm text-danger">
            {err("dietaryMark")}
          </p>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Category" htmlFor={`${id}-cat`} error={err("categoryId")}>
          <select
            id={`${id}-cat`}
            value={categoryId}
            disabled={readOnly}
            onChange={(e) => setCategoryId(e.target.value)}
            className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
          >
            {props.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.parentId
                  ? `${props.categories.find((p) => p.id === c.parentId)?.name ?? ""} / ${c.name}`
                  : c.name}
              </option>
            ))}
          </select>
        </Field>
        {props.counters.length > 1 ? (
          <Field
            label="Kitchen counter"
            htmlFor={`${id}-counter`}
            hint="Where this dish is made."
            error={err("stationKey")}
          >
            <select
              id={`${id}-counter`}
              value={stationKey}
              disabled={readOnly}
              onChange={(e) => setStationKey(e.target.value)}
              className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
            >
              {props.counters.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-base font-medium">Prices</legend>
        {err("variants") ? (
          <p role="alert" className="text-sm text-danger">
            {err("variants")}
          </p>
        ) : null}
        <ul className="flex flex-col gap-3">
          {sizes.map((s, i) => (
            <li
              key={s.key}
              className={cn(
                "grid items-start gap-2",
                sizes.length > 1 ? "grid-cols-[1fr_9rem_auto]" : "grid-cols-[9rem]",
              )}
            >
              {sizes.length > 1 ? (
                <Field
                  label={`Size ${i + 1} name`}
                  htmlFor={`${id}-size-${s.key}`}
                  error={err(`variants.${i}.name`)}
                >
                  <Input
                    id={`${id}-size-${s.key}`}
                    value={s.name}
                    maxLength={60}
                    placeholder={i === 0 ? "For example Half" : "For example Full"}
                    disabled={readOnly}
                    onChange={(e) =>
                      setSizes((l) =>
                        l.map((x) => (x.key === s.key ? { ...x, name: e.target.value } : x)),
                      )
                    }
                    aria-invalid={err(`variants.${i}.name`) ? true : undefined}
                  />
                </Field>
              ) : null}
              <MoneyInput
                label={sizes.length > 1 ? `${s.name || `Size ${i + 1}`} price` : "Price"}
                valuePaise={s.price}
                disabled={readOnly}
                error={err(`variants.${i}.pricePaise`)}
                onChange={(price) =>
                  setSizes((l) => l.map((x) => (x.key === s.key ? { ...x, price } : x)))
                }
              />
              {sizes.length > 1 ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="mt-7"
                  aria-label={`Remove size ${i + 1}`}
                  disabled={readOnly}
                  onClick={() => setSizes((l) => l.filter((x) => x.key !== s.key))}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {!readOnly ? (
          <div>
            <Button
              variant="outline"
              size="sm"
              disabled={sizes.length >= MAX_VARIANTS}
              onClick={() =>
                setSizes((l) => [...l, { key: nextKey(), name: "", price: null, available: true }])
              }
            >
              <Plus aria-hidden="true" />
              Add a size
            </Button>
          </div>
        ) : null}
      </fieldset>

      <Field
        label="Tax rate"
        htmlFor={`${id}-tax`}
        hint="The rate applied to this dish."
        error={err("taxRateName")}
      >
        <select
          id={`${id}-tax`}
          value={taxRateName}
          disabled={readOnly}
          onChange={(e) => setTaxRateName(e.target.value)}
          className="h-(--input-height) w-full max-w-xs rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
        >
          {props.taxRateNames.length === 0 ? (
            <option value="">Add a tax rate in Billing and tax first</option>
          ) : null}
          {props.taxRateNames.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </Field>

      <details className="rounded-(--card-radius) border border-border p-3">
        <summary className="min-h-11 cursor-pointer py-2 font-medium">More details</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Field label="Spice level" htmlFor={`${id}-spice`} error={err("spiceLevel")}>
            <select
              id={`${id}-spice`}
              value={spice}
              disabled={readOnly}
              onChange={(e) => setSpice(e.target.value)}
              className="h-(--input-height) w-full rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base"
            >
              <option value="">Not stated</option>
              <option value="0">Not spicy</option>
              <option value="1">Mild</option>
              <option value="2">Medium</option>
              <option value="3">Hot</option>
            </select>
          </Field>
          <Field label="Preparation minutes" htmlFor={`${id}-prep`} error={err("prepMinutes")}>
            <Input
              id={`${id}-prep`}
              type="number"
              inputMode="numeric"
              min={0}
              max={600}
              value={prep}
              disabled={readOnly}
              onChange={(e) => setPrep(e.target.value)}
            />
          </Field>
          <Field
            label="Allergens"
            htmlFor={`${id}-allergens`}
            hint="For example milk, nuts."
            error={err("allergens")}
            className="sm:col-span-3"
          >
            <Input
              id={`${id}-allergens`}
              value={allergens}
              maxLength={200}
              disabled={readOnly}
              onChange={(e) => setAllergens(e.target.value)}
            />
          </Field>
        </div>
      </details>

      {item ? (
        <section aria-labelledby={`${id}-extras`} className="flex flex-col gap-3">
          <h3 id={`${id}-extras`} className="text-base font-medium">
            Extras
          </h3>
          {attached.length === 0 ? (
            <p className="text-text-muted">No extras. Add a group such as Dips or Spice level.</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {attached.map((g, i) => (
              <li
                key={g.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-(--card-radius) border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{g.name}</p>
                  <p className="text-sm text-text-muted">{describeSelection(g)}</p>
                  <p className="truncate text-sm text-text-muted">
                    {g.modifiers.map((m) => m.name).join(", ")}
                  </p>
                </div>
                {perms.manage ? (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${g.name} up`}
                      disabled={i === 0}
                      onClick={() => void move(i, -1)}
                    >
                      <ArrowUp aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Move ${g.name} down`}
                      disabled={i === attached.length - 1}
                      onClick={() => void move(i, 1)}
                    >
                      <ArrowDown aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${g.name}`}
                      onClick={() => setGroupDialog({ group: g })}
                    >
                      <Pencil aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${g.name} from this dish`}
                      onClick={() =>
                        void run(detachGroupAction, { itemId: item.id, groupId: g.id })
                      }
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {perms.manage ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setGroupDialog({ group: null })}>
                <Plus aria-hidden="true" />
                Add a group of extras
              </Button>
              {available.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm">
                      Use a group you already have
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    {available.map((g) => (
                      <DropdownMenuItem
                        key={g.id}
                        onSelect={() =>
                          void run(attachGroupAction, { itemId: item.id, groupId: g.id })
                        }
                      >
                        {g.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          ) : null}
          {groupDialog ? (
            <GroupEditorDialog
              key={groupDialog.group?.id ?? "new"}
              group={groupDialog.group}
              itemId={item.id}
              open
              onOpenChange={(o) => (o ? undefined : setGroupDialog(null))}
              canManage={perms.manage}
            />
          ) : null}
        </section>
      ) : (
        <p className="text-sm text-text-muted">Save the dish first, then add extras and times.</p>
      )}

      {item ? (
        <ScheduleEditor
          target={{ itemId: item.id }}
          windows={props.schedule}
          canManage={perms.manage}
          label={item.name}
        />
      ) : null}

      {item ? (
        <section
          aria-label="Availability and publishing"
          className="flex flex-col gap-4 rounded-(--card-radius) border border-border p-4"
        >
          {props.outlet ? (
            <div className="flex items-start gap-3">
              <Switch
                id={`${id}-sold`}
                checked={props.soldOutHere}
                disabled={!perms.availability}
                onCheckedChange={(on) =>
                  void run(soldOutAction, {
                    branchId: props.outlet?.id,
                    kind: "item",
                    id: item.id,
                    soldOut: on,
                  })
                }
              />
              <div className="flex flex-col gap-0.5 pt-2.5">
                <Label htmlFor={`${id}-sold`}>Sold out today</Label>
                <p className="text-sm text-text-muted">
                  {props.soldOutHere
                    ? `Guests at ${props.outlet.name} see it as sold out.`
                    : "Guests can order it."}
                </p>
              </div>
            </div>
          ) : null}
          <div className="flex items-start gap-3">
            <Switch
              id={`${id}-published`}
              checked={published}
              disabled={!perms.publish}
              onCheckedChange={(on) =>
                void run(itemStatusAction, { itemId: item.id, status: on ? "published" : "draft" })
              }
            />
            <div className="flex flex-col gap-0.5 pt-2.5">
              <Label htmlFor={`${id}-published`}>Published</Label>
              <p className="text-sm text-text-muted">
                {published ? "Guests can see it." : "Only your team can see it."}
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {perms.manage ? (
        <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-border bg-surface px-4 py-3 pb-safe md:-mx-0 md:rounded-b-(--card-radius)">
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? "Saving" : item ? "Save changes" : "Add dish"}
          </Button>
          <Button asChild variant="ghost">
            <a href={props.backHref}>{item ? "Close" : "Cancel"}</a>
          </Button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      {header}
      {item && props.outlets && props.outlets.length > 0 ? (
        <Tabs defaultValue="details">
          <TabsList>
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="outlets">Outlets</TabsTrigger>
          </TabsList>
          <TabsContent value="details" className="pt-4">
            {details}
          </TabsContent>
          <TabsContent value="outlets" className="pt-4">
            <OutletsTab itemId={item.id} itemAvailable={item.available} rows={props.outlets} />
          </TabsContent>
        </Tabs>
      ) : (
        details
      )}
      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {item?.name}?</DialogTitle>
            <DialogDescription>
              It is removed from the menu and from every outlet. Orders already placed keep what
              guests ordered.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                if (!item) return;
                const r = await run(deleteItemAction, { itemId: item.id });
                if (r.status === "ok") router.push(props.backHref);
                setConfirmDelete(false);
              }}
            >
              Delete dish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
