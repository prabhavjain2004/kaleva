"use client";

import * as React from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  CheckCircle2,
  FileUp,
  Plus,
  RotateCcw,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DietaryMark } from "@/components/shared/dietary-mark";
import { cn } from "@/lib/cn";
import { IDLE, type ActionState } from "@/lib/http/action";
import type { ImportPlan } from "@/modules/menu/client";
import {
  mergePages,
  reviewToCsv,
  toReviewDishes,
  type ExtractedPage,
  type ImportDefaults,
  type ReviewDish,
} from "@/modules/menu-extract/client";
import { applyImportAction, checkImportAction } from "@/app/(staff)/app/(shell)/menu/actions";
import { MAX_PAGES, preparePages, type PageImage } from "./page-images";
import { publishedNote } from "./published-note";
import { MenuRunnerProvider, MenuStatus, useMenuRun } from "./use-menu-run";

type Phase = "pick" | "reading" | "review" | "done";
type PageState = {
  label: string;
  state: "waiting" | "reading" | "done" | "failed";
  message?: string;
};

const MARK_OPTIONS = [
  { value: "veg", label: "Vegetarian" },
  { value: "non_veg", label: "Non-vegetarian" },
  { value: "egg", label: "Contains egg" },
] as const;

export type PhotoImportProps = {
  /** False when no reading key is set; the screen then says so instead of failing page by page. */
  enabled: boolean;
  taxRateNames: string[];
  stationKeys: string[];
  /** Whether this person may publish. Without it the dishes are added as drafts. */
  canPublish: boolean;
};

/**
 * Menu from photos or a PDF (Tech_3.5.4). Pick files, we read each page, the owner reviews and edits every dish in a
 * table, and the result goes through the ordinary menu check and import. Nothing is saved until the last button, and
 * everything saved starts as a draft.
 */
export function PhotoImport(props: PhotoImportProps) {
  return (
    <MenuRunnerProvider>
      <Flow {...props} />
    </MenuRunnerProvider>
  );
}

function Flow({ enabled, taxRateNames, stationKeys, canPublish }: PhotoImportProps) {
  const { run } = useMenuRun();
  const [phase, setPhase] = useState<Phase>("pick");
  const [problems, setProblems] = useState<string[]>([]);
  const [cutOff, setCutOff] = useState(false);
  const [pages, setPages] = useState<PageState[]>([]);
  const [dishes, setDishes] = useState<ReviewDish[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [checked, setChecked] = useState<{
    csv: string;
    plan: ImportPlan | null;
    rowToDish: number[];
    error: string | null;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<ImportPlan | null>(null);

  const ownRates = taxRateNames.filter((n) => n !== "No tax");
  const needsTax = ownRates.length > 1;
  const [defaults, setDefaults] = useState<ImportDefaults>({ taxRate: "", counter: "" });

  const sources = useRef<PageImage[]>([]);
  const results = useRef<(ExtractedPage | null)[]>([]);

  /* ---------- Reading ---------- */

  const readPages = async (indices: number[]) => {
    setPhase("reading");
    let stop = false;
    for (const index of indices) {
      const source = sources.current[index];
      if (!source || stop) continue;
      setPages((all) =>
        all.map((p, i) => (i === index ? { label: p.label, state: "reading" } : p)),
      );
      let failure: string | null = null;
      try {
        const form = new FormData();
        form.set("file", source.blob, "page.jpg");
        const response = await fetch("/api/menu/extract", { method: "POST", body: form });
        if (response.ok) {
          results.current[index] = (await response.json()) as ExtractedPage;
        } else {
          const body = (await response.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          failure = body?.error?.message ?? "We could not read this page.";
          // A busy or switched-off reader will fail the next page the same way, so stop asking.
          if (response.status === 429 || response.status === 503 || response.status === 401)
            stop = true;
        }
      } catch {
        failure = "We could not reach the server. Check your connection and try again.";
        stop = true;
      }
      setPages((all) =>
        all.map((p, i) =>
          i === index
            ? failure
              ? { label: p.label, state: "failed", message: failure }
              : { label: p.label, state: "done" }
            : p,
        ),
      );
    }
    // Pages that were never tried (we stopped early) wait for another go.
    setPages((all) => all.map((p) => (p.state === "reading" ? { ...p, state: "waiting" } : p)));
  };

  const choose = async (picked: FileList | null) => {
    if (!picked || picked.length === 0) return;
    setProblems([]);
    setPreparing(true);
    const prepared = await preparePages([...picked]);
    setPreparing(false);
    setProblems(prepared.problems);
    setCutOff(prepared.cutOff);
    if (prepared.pages.length === 0) return;
    sources.current = prepared.pages;
    results.current = prepared.pages.map(() => null);
    setPages(prepared.pages.map((p) => ({ label: p.label, state: "waiting" })));
    await readPages(prepared.pages.map((_, i) => i));
  };

  const finished =
    pages.length > 0 && pages.every((p) => p.state === "done" || p.state === "failed");
  const anyFailed = pages.some((p) => p.state === "failed" || p.state === "waiting");
  const pagesRead = pages.filter((p) => p.state === "done").length;

  const startReview = () => {
    const read = results.current.filter((r): r is ExtractedPage => r !== null);
    const merged = mergePages(read);
    setDishes(toReviewDishes(merged.dishes));
    setNotes([...new Set(read.map((r) => r.notes).filter((n): n is string => Boolean(n)))]);
    setSkipped(read.reduce((n, r) => n + r.skipped, 0));
    setTruncated(merged.truncated);
    setChecked(null);
    setPhase("review");
  };

  // With every page read and nothing wrong, go straight to the review.
  useEffect(() => {
    if (phase === "reading" && finished && !anyFailed) startReview();
  }, [phase, finished, anyFailed]);

  const startOver = () => {
    sources.current = [];
    results.current = [];
    setPages([]);
    setDishes([]);
    setChecked(null);
    setDone(null);
    setPhase("pick");
  };

  /* ---------- Checking ---------- */

  const csv = useMemo(() => reviewToCsv(dishes, defaults), [dishes, defaults]);
  const blocked = needsTax && defaults.taxRate === "";
  const canCheck = dishes.length > 0 && !blocked;

  // The menu is checked a moment after the last edit. A result counts only while it matches what is on screen.
  useEffect(() => {
    if (phase !== "review" || !canCheck) return;
    const timer = setTimeout(async () => {
      const form = new FormData();
      form.set("csv", csv.csv);
      try {
        const result = await checkImportAction(IDLE as ActionState<ImportPlan>, form);
        setChecked({
          csv: csv.csv,
          plan: result.status === "ok" && result.data ? result.data : null,
          rowToDish: csv.rowToDish,
          error: result.status === "error" ? result.message : null,
        });
      } catch {
        setChecked({
          csv: csv.csv,
          plan: null,
          rowToDish: csv.rowToDish,
          error: "We could not check the menu. Try again.",
        });
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [phase, canCheck, csv]);

  const fresh = canCheck && checked?.csv === csv.csv ? checked : null;
  const plan = fresh?.plan ?? null;
  const checkError = fresh?.error ?? null;
  const checking = canCheck && fresh === null;

  const problemsByDish = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const e of plan?.errors ?? []) {
      const index = fresh?.rowToDish[e.row] ?? -1;
      if (index < 0) continue;
      map.set(index, [...(map.get(index) ?? []), e.message]);
    }
    return map;
  }, [plan, fresh]);
  const looseProblems = (plan?.errors ?? []).filter((e) => (fresh?.rowToDish[e.row] ?? -1) < 0);

  const guessed = dishes.filter((d) => d.markGuessed).length;
  const ready =
    plan !== null &&
    plan.errors.length === 0 &&
    !checking &&
    !blocked &&
    guessed === 0 &&
    dishes.length > 0;

  const doImport = async () => {
    setImporting(true);
    const result = await run(applyImportAction, { csv: csv.csv }, { refresh: false });
    setImporting(false);
    if (result.status === "ok" && result.data) {
      setDone(result.data);
      setPhase("done");
    }
  };

  /* ---------- Editing ---------- */

  const patch = (id: string, change: Partial<ReviewDish>) =>
    setDishes((all) => all.map((d) => (d.id === id ? { ...d, ...change } : d)));
  const patchSize = (id: string, index: number, change: Partial<ReviewDish["sizes"][number]>) =>
    setDishes((all) =>
      all.map((d) =>
        d.id === id
          ? { ...d, sizes: d.sizes.map((s, i) => (i === index ? { ...s, ...change } : s)) }
          : d,
      ),
    );
  const addSize = (id: string) =>
    setDishes((all) =>
      all.map((d) =>
        d.id === id && d.sizes.length < 8
          ? {
              ...d,
              // A second size needs a name on the first one too, so the first becomes "Regular".
              sizes: [
                ...d.sizes.map((s, i) =>
                  i === 0 && s.name.trim() === "" ? { ...s, name: "Regular" } : s,
                ),
                { name: "", price: "" },
              ],
            }
          : d,
      ),
    );
  const removeSize = (id: string, index: number) =>
    setDishes((all) =>
      all.map((d) =>
        d.id === id && d.sizes.length > 1
          ? { ...d, sizes: d.sizes.filter((_, i) => i !== index) }
          : d,
      ),
    );
  const removeDish = (id: string) => setDishes((all) => all.filter((d) => d.id !== id));
  const addDish = (category: string) =>
    setDishes((all) => {
      const at = all.map((d) => d.category).lastIndexOf(category);
      const fresh: ReviewDish = {
        id: `dish-new-${Date.now()}-${all.length}`,
        category,
        name: "",
        description: "",
        mark: "",
        markGuessed: false,
        sizes: [{ name: "", price: "" }],
      };
      return at < 0 ? [...all, fresh] : [...all.slice(0, at + 1), fresh, ...all.slice(at + 1)];
    });
  const renameCategory = (from: string, to: string) =>
    setDishes((all) => all.map((d) => (d.category === from ? { ...d, category: to } : d)));

  const categories = [...new Set(dishes.map((d) => d.category))];

  /* ---------- Screens ---------- */

  if (phase === "done" && done) {
    return (
      <Card className="flex flex-col items-start gap-3 p-6">
        <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
        <h2 className="text-xl font-semibold">
          {done.itemCount} {done.itemCount === 1 ? "dish" : "dishes"} added
        </h2>
        <p className="text-text-muted">{publishedNote(done.summary)}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/app/menu">Go to the menu</Link>
          </Button>
          <Button variant="outline" onClick={startOver}>
            Read another menu
          </Button>
        </div>
      </Card>
    );
  }

  // Shown at the top and again at the end of the list. Both buttons do the same thing: they confirm every guessed mark.
  const marksAlert =
    guessed > 0 ? (
      <Alert
        tone="warning"
        title={`Check the veg marks on ${guessed} ${guessed === 1 ? "dish" : "dishes"}`}
      >
        The menu did not show a mark for these, so we guessed from the name. Look at the dishes
        marked Check.
        <div className="mt-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDishes((all) => all.map((d) => ({ ...d, markGuessed: false })))}
          >
            They all look right
          </Button>
        </div>
      </Alert>
    ) : null;

  if (phase === "review") {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">Check your menu</h2>
          <p className="max-w-prose text-text-muted">
            We read {dishes.length} {dishes.length === 1 ? "dish" : "dishes"} in {categories.length}{" "}
            {categories.length === 1 ? "category" : "categories"}. Fix anything that looks wrong.
            Nothing is added until you press the button at the bottom.
          </p>
        </div>

        {canPublish ? (
          <Alert tone="info">
            Dishes you add are published straight away, so guests can see and order them. You can
            hide any category or dish later from the Menu.
          </Alert>
        ) : (
          <Alert tone="warning">
            You can add these dishes, but they will be drafts. Someone with permission to publish
            has to make them live.
          </Alert>
        )}
        {skipped > 0 ? (
          <Alert tone="warning">
            {skipped} {skipped === 1 ? "entry" : "entries"} could not be read and{" "}
            {skipped === 1 ? "was" : "were"} left out. Compare with your menu and add anything
            missing.
          </Alert>
        ) : null}
        {truncated ? (
          <Alert tone="warning">
            That is a very long menu. We kept the first 600 dishes. Import again for the rest.
          </Alert>
        ) : null}
        {notes.map((n) => (
          <Alert key={n} tone="info">
            {n}
          </Alert>
        ))}
        {marksAlert}

        {(ownRates.length > 0 || stationKeys.length > 1) && (
          <Card className="grid gap-4 p-4 sm:grid-cols-2">
            {ownRates.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="photo-tax" className="font-medium">
                  Tax rate for these dishes
                </label>
                <NativeSelect
                  id="photo-tax"
                  value={defaults.taxRate}
                  onChange={(v) => setDefaults((d) => ({ ...d, taxRate: v }))}
                  invalid={blocked}
                >
                  <option value="">{needsTax ? "Choose a tax rate" : "Use my tax rate"}</option>
                  {taxRateNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </NativeSelect>
                <p className="text-sm text-text-muted">
                  {blocked
                    ? "Choose one to continue. You can change a dish later."
                    : "You can change a dish later."}
                </p>
              </div>
            ) : null}
            {stationKeys.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="photo-counter" className="font-medium">
                  Kitchen counter for these dishes
                </label>
                <NativeSelect
                  id="photo-counter"
                  value={defaults.counter}
                  onChange={(v) => setDefaults((d) => ({ ...d, counter: v }))}
                >
                  <option value="">Main kitchen</option>
                  {stationKeys.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
          </Card>
        )}

        {looseProblems.length > 0 ? (
          <Alert tone="danger" title="Fix these first">
            <ul className="list-disc pl-4">
              {looseProblems.slice(0, 5).map((p, i) => (
                <li key={i}>{p.message}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {checkError ? <Alert tone="danger">{checkError}</Alert> : null}

        {categories.map((category) => (
          <section key={category} aria-label={category} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                aria-label={`Category name, ${category}`}
                className="max-w-xs font-semibold"
                defaultValue={category}
                onBlur={(e) => {
                  const next = e.target.value.trim();
                  if (next && next !== category) renameCategory(category, next);
                  else e.target.value = category;
                }}
              />
              <span className="text-sm text-text-muted">
                {dishes.filter((d) => d.category === category).length} dishes
              </span>
            </div>
            {dishes.map((dish, index) =>
              dish.category === category ? (
                <DishCard
                  key={dish.id}
                  dish={dish}
                  number={index + 1}
                  problems={problemsByDish.get(index) ?? []}
                  onChange={(change) => patch(dish.id, change)}
                  onSize={(i, change) => patchSize(dish.id, i, change)}
                  onAddSize={() => addSize(dish.id)}
                  onRemoveSize={(i) => removeSize(dish.id, i)}
                  onRemove={() => removeDish(dish.id)}
                />
              ) : null,
            )}
            <div>
              <Button variant="ghost" size="sm" onClick={() => addDish(category)}>
                <Plus aria-hidden="true" /> Add a dish to {category}
              </Button>
            </div>
          </section>
        ))}

        <div>
          <Button variant="outline" onClick={() => addDish(categories.at(-1) ?? "Menu")}>
            <Plus aria-hidden="true" /> Add a dish
          </Button>
        </div>

        {marksAlert}

        <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t border-border bg-surface/95 px-1 py-3 backdrop-blur">
          <Button disabled={!ready || importing} onClick={() => void doImport()}>
            {importing
              ? "Adding"
              : `Add ${dishes.length} ${dishes.length === 1 ? "dish" : "dishes"} to my menu`}
          </Button>
          <Button variant="ghost" onClick={startOver}>
            <RotateCcw aria-hidden="true" /> Start again
          </Button>
          <p role="status" className="flex items-center gap-2 text-sm text-text-muted">
            {checking ? (
              <>
                <Spinner size="sm" label="" /> Checking
              </>
            ) : blocked ? (
              "Choose a tax rate to continue."
            ) : guessed > 0 ? (
              "Check the veg marks to continue."
            ) : plan && plan.errors.length > 0 ? (
              `${plan.errors.length} ${plan.errors.length === 1 ? "thing needs" : "things need"} fixing.`
            ) : ready ? (
              "Everything checks out."
            ) : null}
          </p>
          <MenuStatus />
        </div>
      </div>
    );
  }

  /* ---------- Pick and reading ---------- */

  return (
    <div className="flex flex-col gap-5">
      {!enabled ? (
        <Alert tone="warning" title="Reading menus from pictures is not switched on yet">
          You can still add your dishes by hand.
        </Alert>
      ) : null}

      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-lg font-semibold">1. Add your menu</h2>
        <p className="max-w-prose text-text-muted">
          Take photos of the menu pages, or choose photos or a PDF you already have. Up to{" "}
          {MAX_PAGES} pages at a time. Straight, well-lit photos work best.
        </p>
        <PickButtons
          disabled={!enabled || preparing || phase === "reading"}
          onFiles={(f) => void choose(f)}
        />
        {preparing ? (
          <p role="status" className="flex items-center gap-2 text-text-muted">
            <Spinner size="sm" label="" /> Getting your pages ready
          </p>
        ) : null}
        {problems.map((p) => (
          <Alert key={p} tone="danger">
            {p}
          </Alert>
        ))}
        {cutOff ? (
          <Alert tone="warning">
            We read the first {MAX_PAGES} pages. Do the rest in a second go; dishes with the same
            name in the same category are updated, not repeated.
          </Alert>
        ) : null}
      </Card>

      {pages.length > 0 ? (
        <Card className="flex flex-col gap-3 p-5">
          <h2 className="text-lg font-semibold">2. Reading your pages</h2>
          <ul className="flex flex-col gap-2">
            {pages.map((p, i) => (
              <li key={`${p.label}-${i}`} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{p.label}</span>
                <PageBadge state={p.state} />
                {p.message ? <span className="w-full text-sm text-danger">{p.message}</span> : null}
              </li>
            ))}
          </ul>
          {phase === "reading" && !finished && pages.some((p) => p.state === "reading") ? (
            <p role="status" className="text-sm text-text-muted">
              This can take a minute or two for a long menu. Keep this page open.
            </p>
          ) : null}
          {finished || pages.some((p) => p.state === "waiting") ? (
            anyFailed ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button
                  variant="outline"
                  onClick={() =>
                    void readPages(
                      pages.flatMap((p, i) =>
                        p.state === "failed" || p.state === "waiting" ? [i] : [],
                      ),
                    )
                  }
                >
                  <RotateCcw aria-hidden="true" /> Try the unread pages again
                </Button>
                {pagesRead > 0 ? (
                  <Button onClick={startReview}>
                    Continue with {pagesRead} {pagesRead === 1 ? "page" : "pages"}
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={startOver}>
                  Start again
                </Button>
              </div>
            ) : null
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

function PageBadge({ state }: { state: PageState["state"] }) {
  if (state === "reading")
    return (
      <Badge tone="info">
        <Spinner size="sm" label="" /> Reading
      </Badge>
    );
  if (state === "done")
    return (
      <Badge tone="success">
        <CheckCircle2 className="size-4" aria-hidden="true" /> Read
      </Badge>
    );
  if (state === "failed")
    return (
      <Badge tone="danger">
        <TriangleAlert className="size-4" aria-hidden="true" /> Could not read
      </Badge>
    );
  return <Badge>Waiting</Badge>;
}

function PickButtons({
  disabled,
  onFiles,
}: {
  disabled: boolean;
  onFiles: (files: FileList | null) => void;
}) {
  const fileId = useId();
  const cameraId = useId();
  return (
    <div className="flex flex-wrap gap-2">
      <input
        id={fileId}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf,.pdf"
        multiple
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        id={cameraId}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <Button
        asChild
        variant="primary"
        className={cn(disabled && "pointer-events-none opacity-50")}
      >
        <label htmlFor={fileId}>
          <FileUp aria-hidden="true" /> Choose photos or a PDF
        </label>
      </Button>
      <Button
        asChild
        variant="outline"
        className={cn(disabled && "pointer-events-none opacity-50")}
      >
        <label htmlFor={cameraId}>
          <Camera aria-hidden="true" /> Take a photo
        </label>
      </Button>
    </div>
  );
}

function NativeSelect({
  id,
  value,
  onChange,
  invalid,
  className,
  children,
  ...rest
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  className?: string;
  children: React.ReactNode;
} & Omit<React.ComponentProps<"select">, "onChange" | "value">) {
  return (
    <select
      id={id}
      value={value}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-(--input-height) w-full min-w-0 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text aria-invalid:border-danger",
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}

function DishCard({
  dish,
  number,
  problems,
  onChange,
  onSize,
  onAddSize,
  onRemoveSize,
  onRemove,
}: {
  dish: ReviewDish;
  number: number;
  problems: string[];
  onChange: (change: Partial<ReviewDish>) => void;
  onSize: (index: number, change: Partial<ReviewDish["sizes"][number]>) => void;
  onAddSize: () => void;
  onRemoveSize: (index: number) => void;
  onRemove: () => void;
}) {
  const label = dish.name.trim() || `dish ${number}`;
  return (
    <Card
      className={cn(
        "flex flex-col gap-3 p-4",
        problems.length > 0 && "border-danger",
        dish.markGuessed && problems.length === 0 && "border-warning",
      )}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <Input
          aria-label={`Name of ${label}`}
          placeholder="Dish name"
          value={dish.name}
          maxLength={120}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <div className="flex items-center gap-2">
          {dish.mark ? <DietaryMark kind={dish.mark} /> : null}
          <NativeSelect
            aria-label={`Veg mark of ${label}`}
            value={dish.mark}
            invalid={dish.mark === ""}
            onChange={(v) => onChange({ mark: v as ReviewDish["mark"], markGuessed: false })}
          >
            <option value="">Choose a mark</option>
            {MARK_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </NativeSelect>
          {dish.markGuessed ? <Badge tone="warning">Check</Badge> : null}
        </div>
      </div>
      <Input
        aria-label={`Description of ${label}`}
        placeholder="Description (optional)"
        value={dish.description}
        maxLength={500}
        onChange={(e) => onChange({ description: e.target.value })}
      />
      <div className="flex flex-col gap-2">
        {dish.sizes.map((size, i) => (
          <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2">
            <Input
              aria-label={`Size name ${i + 1} of ${label}`}
              placeholder={dish.sizes.length > 1 ? "Size, for example Half" : "Size (optional)"}
              value={size.name}
              maxLength={60}
              onChange={(e) => onSize(i, { name: e.target.value })}
            />
            <Input
              aria-label={`Price ${i + 1} of ${label}, in rupees`}
              inputMode="decimal"
              placeholder="Price"
              value={size.price}
              onChange={(e) => onSize(i, { price: e.target.value })}
            />
            {dish.sizes.length > 1 ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove size ${i + 1} of ${label}`}
                onClick={() => onRemoveSize(i)}
              >
                <X aria-hidden="true" />
              </Button>
            ) : (
              <span className="size-11" aria-hidden="true" />
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={onAddSize} disabled={dish.sizes.length >= 8}>
          <Plus aria-hidden="true" /> Add a size
        </Button>
        <Button variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove ${label}`}>
          <Trash2 aria-hidden="true" /> Remove dish
        </Button>
      </div>
      {problems.length > 0 ? (
        <ul
          className="flex flex-col gap-1 text-sm text-danger"
          aria-label={`Problems with ${label}`}
        >
          {problems.map((p, i) => (
            <li key={i} className="flex gap-1.5">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {p}
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
