"use client";

import * as React from "react";
import { useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type { ImportPlan } from "@/modules/menu/client";
import { applyImportAction, checkImportAction } from "@/app/(staff)/app/(shell)/menu/actions";
import { publishedNote } from "./published-note";
import { MenuRunnerProvider, MenuStatus, useMenuRun } from "./use-menu-run";

const STEPS = ["Download the template", "Upload your file", "Check results", "Import"] as const;
const MAX_BYTES = 1_000_000;

/**
 * The import wizard (UX_3.5.1): download the template, upload a file, check the results by row, import. Nothing is
 * written until the last step, and the button stays off while problems remain.
 */
export function ImportWizard() {
  return (
    <MenuRunnerProvider>
      <Wizard />
    </MenuRunnerProvider>
  );
}

function Wizard() {
  const { run } = useMenuRun();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<ImportPlan | null>(null);

  const step = done ? 3 : plan ? 2 : file ? 2 : 1;

  const choose = async (picked: File | undefined) => {
    setPlan(null);
    setFileError(null);
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      setFileError("This file is too large. Keep it under 1 MB.");
      return;
    }
    if (!/\.csv$/i.test(picked.name) && picked.type !== "text/csv") {
      setFileError("Use a CSV file. In your spreadsheet, choose Save as, then CSV.");
      return;
    }
    const text = await picked.text();
    setFile({ name: picked.name, text });
    setChecking(true);
    const result = await run(checkImportAction, { csv: text }, { refresh: false });
    setChecking(false);
    if (result.status === "ok" && result.data) setPlan(result.data);
    else if (result.status === "error") setFileError(result.message);
  };

  const doImport = async () => {
    if (!file) return;
    setImporting(true);
    const result = await run(applyImportAction, { csv: file.text });
    setImporting(false);
    if (result.status === "ok" && result.data) setDone(result.data);
    else if (result.status === "error") {
      setFileError(result.message);
      setPlan(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <ol aria-label="Steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? "step" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-(--button-radius) border px-3 py-2 text-sm",
              i === step
                ? "border-primary bg-primary-soft font-medium text-primary"
                : i < step
                  ? "border-border text-text"
                  : "border-border text-text-muted",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-xs",
                i < step ? "border-primary bg-primary text-on-primary" : "border-current",
              )}
            >
              {i < step ? <Check className="size-3.5" /> : i + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {done ? (
        <Card className="flex flex-col items-start gap-3 p-6">
          <CheckCircle2 className="size-8 text-success" aria-hidden="true" />
          <h2 className="text-xl font-semibold">{done.itemCount} dishes imported</h2>
          <Summary plan={done} />
          <p className="text-text-muted">{publishedNote(done.summary)}</p>
          <Button asChild>
            <Link href="/app/menu">Go to the menu</Link>
          </Button>
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-lg font-semibold">1. Download the template</h2>
            <p className="max-w-prose text-text-muted">
              It lists the columns and has a few example dishes. One row per size. Fill it in with a
              spreadsheet, then save it as CSV.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                {/* A file download from a route handler, not a page, so a plain link is right. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/app/menu/template">
                  <Download aria-hidden="true" />
                  Download the template
                </a>
              </Button>
              <Button asChild variant="ghost">
                {/* A file download from a route handler, not a page, so a plain link is right. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a href="/app/menu/export">Or export your current menu</a>
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col gap-3 p-5">
            <h2 className="text-lg font-semibold">2. Upload your file</h2>
            <input
              ref={input}
              id={inputId}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                void choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button
                asChild
                variant="outline"
                className={cn(checking && "pointer-events-none opacity-50")}
              >
                <label htmlFor={inputId}>
                  <FileSpreadsheet aria-hidden="true" />
                  {file ? "Choose another file" : "Choose a CSV file"}
                </label>
              </Button>
              {file ? <span className="text-text-muted">{file.name}</span> : null}
            </div>
            {fileError ? <Alert tone="danger">{fileError}</Alert> : null}
          </Card>

          {checking ? (
            <p role="status" className="flex items-center gap-2 text-text-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Checking your file
            </p>
          ) : null}

          {plan ? (
            <Card className="flex flex-col gap-4 p-5">
              <h2 className="text-lg font-semibold">3. Check results</h2>
              {plan.errors.length > 0 ? (
                <>
                  <Alert tone="danger">
                    {plan.errors.length === 1
                      ? "There is 1 problem."
                      : `There are ${plan.errors.length} problems.`}{" "}
                    Fix {plan.errors.length === 1 ? "it" : "them"} in your spreadsheet, save, and
                    upload the file again. Nothing has been imported.
                  </Alert>
                  <ProblemList items={plan.errors} tone="error" />
                </>
              ) : (
                <>
                  <p className="flex items-center gap-2 font-medium">
                    <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
                    {plan.itemCount} {plan.itemCount === 1 ? "dish" : "dishes"} found, no problems.
                  </p>
                  <Summary plan={plan} />
                </>
              )}
              {plan.warnings.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <h3 className="font-medium">Worth a look</h3>
                  <ProblemList items={plan.warnings} tone="warning" />
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
                <h3 className="sr-only">Import</h3>
                <Button
                  disabled={plan.errors.length > 0 || importing}
                  onClick={() => void doImport()}
                >
                  {importing
                    ? "Importing"
                    : `Import ${plan.itemCount} ${plan.itemCount === 1 ? "item" : "items"}`}
                </Button>
                <MenuStatus />
              </div>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

function Summary({ plan }: { plan: ImportPlan }) {
  const s = plan.summary;
  const lines = [
    s.newItems > 0 && `${s.newItems} new ${s.newItems === 1 ? "dish" : "dishes"}`,
    s.updatedItems > 0 && `${s.updatedItems} ${s.updatedItems === 1 ? "dish" : "dishes"} updated`,
    s.newPublished > 0 &&
      `${s.newPublished} new ${s.newPublished === 1 ? "dish is" : "dishes are"} published straight away, so guests can order ${s.newPublished === 1 ? "it" : "them"}`,
    s.needsPrice > 0 &&
      `${s.needsPrice} new ${s.needsPrice === 1 ? "dish needs" : "dishes need"} a price before ${s.needsPrice === 1 ? "it" : "they"} can be published`,
    s.newCategories > 0 &&
      `${s.newCategories} new ${s.newCategories === 1 ? "category" : "categories"}`,
    s.newGroups > 0 && `${s.newGroups} new ${s.newGroups === 1 ? "group" : "groups"} of extras`,
    s.updatedGroups > 0 &&
      `${s.updatedGroups} ${s.updatedGroups === 1 ? "group" : "groups"} of extras updated`,
    s.sizesRemoved > 0 &&
      `${s.sizesRemoved} ${s.sizesRemoved === 1 ? "size" : "sizes"} no longer in the file will be removed`,
  ].filter((l): l is string => typeof l === "string");
  return (
    <div className="flex flex-col gap-2">
      <ul className="list-disc pl-5">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {s.sharedGroupsChanged.length > 0 ? (
        <Alert tone="warning">
          {s.sharedGroupsChanged
            .map((g) => `${g.name} is used by ${g.usedBy} ${g.usedBy === 1 ? "dish" : "dishes"}`)
            .join(". ")}
          . Importing changes it for all of them.
        </Alert>
      ) : null}
    </div>
  );
}

function ProblemList({
  items,
  tone,
}: {
  items: { row: number; column?: string | undefined; message: string }[];
  tone: "error" | "warning";
}) {
  const shown = items.slice(0, 100);
  return (
    <>
      <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-(--card-radius) border border-border p-2">
        {shown.map((p, i) => (
          <li key={`${p.row}-${i}`} className="flex gap-2 rounded-(--button-radius) px-2 py-1.5">
            <TriangleAlert
              className={cn(
                "mt-0.5 size-4 shrink-0",
                tone === "error" ? "text-danger" : "text-warning",
              )}
              aria-hidden="true"
            />
            <span>
              <strong className="font-medium">Row {p.row}:</strong> {p.message}
            </span>
          </li>
        ))}
      </ul>
      {items.length > shown.length ? (
        <p className="text-sm text-text-muted">
          And {items.length - shown.length} more. Fix these first.
        </p>
      ) : null}
    </>
  );
}
