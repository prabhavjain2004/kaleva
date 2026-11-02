"use client";

import * as React from "react";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  CheckCircle,
  CreditCard,
  Download,
  FileSpreadsheet,
  Info,
  Layers,
  Percent,
  TrendingUp,
  UtensilsCrossed,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { addDays } from "@/lib/time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  REPORT_GLOSSARY,
  type DailyCloseView,
  type DiscountsVoidsReport,
  type UnpaidClosuresReport,
  type ItemPerformanceItem,
  type CategoryPerformanceItem,
  type OverviewReport,
  type PaymentMethodSummaryItem,
  type ExportType,
} from "@/modules/reports/client";
import { DailyCloseWizard } from "./daily-close-wizard";
import { UnpaidClosures } from "./unpaid-closures";
import { plural } from "@/lib/plural";

export type ReportsDashboardProps = {
  branchId: string;
  branchName: string;
  isAdmin: boolean;
  canExport: boolean;
  initialOverview: OverviewReport;
  initialItems: { items: ItemPerformanceItem[]; categories: CategoryPerformanceItem[] };
  initialPayments: { methods: PaymentMethodSummaryItem[]; totalCollectedPaise: number };
  initialDiscounts: DiscountsVoidsReport;
  /** Tables closed with money unpaid in the chosen range, and on the business day picked for the daily close (issue #74). */
  initialUnpaid: UnpaidClosuresReport;
  initialUnpaidDay: UnpaidClosuresReport;
  initialDailyClose: DailyCloseView;
  initialDate: string;
  initialFrom: string;
  initialTo: string;
  /** Today's business date for this outlet (its own time zone and day cut-off), not the browser's UTC day. */
  today: string;
};

function formatRupees(paise: number): string {
  return (
    "₹" +
    (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

export function ReportsDashboard({
  branchId,
  isAdmin,
  canExport,
  initialOverview,
  initialItems,
  initialPayments,
  initialDiscounts,
  initialUnpaid,
  initialUnpaidDay,
  initialDailyClose,
  initialDate,
  initialFrom,
  initialTo,
  today: todayStr,
}: ReportsDashboardProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<string>(searchParams.get("tab") ?? "overview");
  const [isGlossaryOpen, setIsGlossaryOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportType, setExportType] = useState<ExportType>("sales");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNote, setExportNote] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(initialTo);
  const [businessDate, setBusinessDate] = useState(initialDate);

  const applyDateFilter = (newFrom: string, newTo: string, newBusinessDate?: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("from", newFrom);
    params.set("to", newTo);
    if (newBusinessDate) {
      params.set("date", newBusinessDate);
    }
    params.set("tab", activeTab);
    router.push(`/app/reports?${params.toString()}`);
  };

  const setPreset = (preset: "today" | "yesterday" | "week" | "month") => {
    if (preset === "today") {
      setFromDate(todayStr);
      setToDate(todayStr);
      setBusinessDate(todayStr);
      applyDateFilter(todayStr, todayStr, todayStr);
    } else if (preset === "yesterday") {
      const yestStr = addDays(todayStr, -1);
      setFromDate(yestStr);
      setToDate(yestStr);
      setBusinessDate(yestStr);
      applyDateFilter(yestStr, yestStr, yestStr);
    } else if (preset === "week") {
      const weekStr = addDays(todayStr, -6);
      setFromDate(weekStr);
      setToDate(todayStr);
      applyDateFilter(weekStr, todayStr, todayStr);
    } else if (preset === "month") {
      const monthStr = `${todayStr.slice(0, 8)}01`;
      setFromDate(monthStr);
      setToDate(todayStr);
      applyDateFilter(monthStr, todayStr, todayStr);
    }
  };

  const handleExport = async () => {
    setExportBusy(true);
    setExportNote(null);
    try {
      const url = `/api/reports/export?type=${exportType}&branchId=${branchId}&from=${fromDate}&to=${toDate}`;
      const res = await fetch(url, { credentials: "same-origin" });
      if (res.status === 202) {
        // A big report is built in the background and sent by email (Tech_7.4.2).
        setExportNote({ tone: "ok", text: "This report is large. We are preparing it and will email you a link that works for 24 hours." });
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setExportNote({ tone: "error", text: body?.error?.message ?? "We could not prepare that file. Try again." });
        return;
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1];
      a.href = href;
      a.download = name ?? `kaleva-${exportType}.csv`;
      a.click();
      URL.revokeObjectURL(href);
      setIsExportOpen(false);
    } catch {
      setExportNote({ tone: "error", text: "We could not reach the server. Check your connection and try again." });
    } finally {
      setExportBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filter and Controls Bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between rounded-xl border border-border bg-surface p-4 shadow-sm">
        {/* Date presets */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={
              fromDate === toDate && fromDate === todayStr
                ? "primary"
                : "secondary"
            }
            onClick={() => setPreset("today")}
          >
            Today
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPreset("yesterday")}>
            Yesterday
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPreset("week")}>
            Last 7 Days
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setPreset("month")}>
            This Month
          </Button>

          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-border">
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 w-36 text-xs"
            />
            <span className="text-xs text-text-muted">to</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 w-36 text-xs"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => applyDateFilter(fromDate, toDate, toDate)}
            >
              Filter
            </Button>
          </div>
        </div>

        {/* Action Buttons: Glossary & Export */}
        <div className="flex items-center gap-2 self-end lg:self-auto">
          {/* Glossary Modal */}
          <Dialog open={isGlossaryOpen} onOpenChange={setIsGlossaryOpen}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" className="gap-1.5 text-xs">
                <BookOpen className="size-3.5" />
                Metrics Glossary
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <BookOpen className="size-5 text-primary" />
                  Reporting Definitions & Glossary
                </DialogTitle>
                <DialogDescription>
                  Single source of truth for all financial, tax, and sales formulas across Kaleva.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 my-2 divide-y divide-border text-sm">
                {Object.values(REPORT_GLOSSARY).map((metric) => (
                  <div key={metric.key} className="pt-3 first:pt-0">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-text">{metric.label}</span>
                      <code className="text-xs font-mono bg-surface-sunken px-2 py-0.5 rounded text-primary">
                        {metric.formula}
                      </code>
                    </div>
                    <p className="text-xs text-text-muted mt-1">{metric.fullDefinition}</p>
                  </div>
                ))}
              </div>
            </DialogContent>
          </Dialog>

          {/* Export CSV Dialog */}
          {canExport && (
            <Dialog open={isExportOpen} onOpenChange={setIsExportOpen}>
              <DialogTrigger asChild>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5 text-xs text-primary border-primary/30 hover:bg-primary/5"
                >
                  <Download className="size-3.5" />
                  Export CSV
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <FileSpreadsheet className="size-5 text-primary" />
                    Export Reporting Data
                  </DialogTitle>
                  <DialogDescription>
                    Download comma-separated spreadsheet data for the period{" "}
                    <strong>{fromDate}</strong> to <strong>{toDate}</strong>.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 my-2">
                  <label className="text-sm font-medium text-text block">Select Report Type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      {
                        id: "sales",
                        label: "Sales & Billing",
                        desc: "Daily revenue, taxes, collected",
                      },
                      { id: "items", label: "Item Ranking", desc: "Sold items & category volume" },
                      {
                        id: "payments",
                        label: "Payment Tenders",
                        desc: "Cash, UPI, Card transactions",
                      },
                      {
                        id: "discounts",
                        label: "Discounts & Voids",
                        desc: "Comps, reductions & reasons",
                      },
                      {
                        id: "accounting",
                        label: "Accounting register",
                        desc: "Paid bills by invoice number, for your accountant",
                      },
                    ].map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setExportType(item.id as ExportType)}
                        className={cn(
                          "flex flex-col text-left p-3 rounded-xl border text-xs transition-colors",
                          exportType === item.id
                            ? "border-primary bg-primary/5 text-text"
                            : "border-border hover:bg-surface-sunken text-text-muted",
                        )}
                      >
                        <span className="font-semibold text-text">{item.label}</span>
                        <span className="text-[11px] mt-0.5">{item.desc}</span>
                      </button>
                    ))}
                  </div>

                  {exportNote ? (
                    <p
                      role="status"
                      className={cn("text-sm", exportNote.tone === "error" ? "text-danger" : "text-text-muted")}
                    >
                      {exportNote.text}
                    </p>
                  ) : null}
                  <div className="pt-2 flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setIsExportOpen(false)}>
                      Close
                    </Button>
                    <Button onClick={handleExport} disabled={exportBusy} className="gap-1.5">
                      <Download className="size-4" /> {exportBusy ? "Preparing" : "Download .CSV"}
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {/* Main Reporting Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          setActiveTab(val);
          const params = new URLSearchParams(searchParams.toString());
          params.set("tab", val);
          router.replace(`/app/reports?${params.toString()}`);
        }}
      >
        <TabsList className="w-full justify-start overflow-x-auto pb-0">
          <TabsTrigger value="overview" className="gap-2">
            <TrendingUp className="size-4" /> Overview
          </TabsTrigger>
          <TabsTrigger value="items" className="gap-2">
            <UtensilsCrossed className="size-4" /> Items & Categories
          </TabsTrigger>
          <TabsTrigger value="payments" className="gap-2">
            <CreditCard className="size-4" /> Payment Tenders
          </TabsTrigger>
          <TabsTrigger value="discounts" className="gap-2">
            <Percent className="size-4" /> Discounts & Voids
          </TabsTrigger>
          <TabsTrigger value="daily-close" className="gap-2">
            <CheckCircle className="size-4" /> Daily Close
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: OVERVIEW */}
        <TabsContent value="overview" className="space-y-6 pt-4">
          {/* 6 KPI Cards with Info tooltips */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Total Billed</span>
                  <span
                    title={REPORT_GLOSSARY.totalBilled?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.totalBilledPaise)}
                </p>
                <span className="text-[11px] text-text-muted">
                  {initialOverview.totalBillsCount} paid bills
                </span>
                {initialOverview.writtenOffPaise > 0 ? (
                  <span className="mt-0.5 block text-[11px] text-text-muted">
                    {formatRupees(initialOverview.writtenOffPaise)} written off at table close
                  </span>
                ) : null}
                {initialOverview.openBillsCount > 0 ? (
                  <span className="mt-0.5 block text-[11px] text-text-muted">
                    Not counted: {initialOverview.openBillsCount} open{" "}
                    {initialOverview.openBillsCount === 1 ? "bill" : "bills"},{" "}
                    {formatRupees(initialOverview.outstandingPaise)} still to collect
                  </span>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Net Sales</span>
                  <span
                    title={REPORT_GLOSSARY.netSales?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.netSalesPaise)}
                </p>
                <span className="text-[11px] text-text-muted">Paid bills, before tax and service charge</span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Collected</span>
                  <span
                    title={REPORT_GLOSSARY.collected?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.collectedPaise)}
                </p>
                <span className="text-[11px] text-text font-medium">
                  All tender received
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Discounts</span>
                  <span
                    title={REPORT_GLOSSARY.discounts?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.discountsPaise)}
                </p>
                <span className="text-[11px] text-text-muted">Reductions & comps</span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Taxes & Service</span>
                  <span
                    title={REPORT_GLOSSARY.taxes?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.taxesPaise + initialOverview.serviceChargePaise)}
                </p>
                <span className="text-[11px] text-text-muted">GST & service charge</span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-muted">Average Spend</span>
                  <span
                    title={REPORT_GLOSSARY.aov?.fullDefinition}
                    className="text-text-muted hover:text-text cursor-help"
                  >
                    <Info className="size-3.5" />
                  </span>
                </div>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialOverview.aovPaise)}
                </p>
                <span className="text-[11px] text-text-muted">AOV per bill</span>
              </CardContent>
            </Card>
          </div>

          {/* Daily Trend Visualizer and Table */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <BarChart3 className="size-5 text-primary" /> Daily Sales & Collection Trend
              </CardTitle>
              <CardDescription>
                Day-by-day progression of net revenue, billed value, and payments received.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {initialOverview.dailyTrend.length === 0 ? (
                <div className="py-12 text-center text-text-muted text-sm">
                  No billing transactions recorded in this date range.
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Visual Bar representation */}
                  <div className="space-y-3">
                    {initialOverview.dailyTrend.map((day) => {
                      const maxBilled = Math.max(
                        ...initialOverview.dailyTrend.map((d) => d.totalBilledPaise),
                        1,
                      );
                      const percent = Math.min(
                        100,
                        Math.round((day.totalBilledPaise / maxBilled) * 100),
                      );

                      return (
                        <div key={day.date} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-text">{day.date}</span>
                            <div className="flex gap-4">
                              <span className="text-text-muted">{day.billsCount} bills</span>
                              <span className="font-semibold text-text">
                                {formatRupees(day.totalBilledPaise)}
                              </span>
                            </div>
                          </div>
                          <div className="h-3 w-full bg-surface-sunken rounded-full overflow-hidden flex">
                            <div
                              className="h-full bg-primary rounded-full transition-all duration-300"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Summary Breakdown Table */}
                  <div className="overflow-x-auto border-t border-border pt-4">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-border text-text-muted font-medium">
                          <th className="py-2">Date</th>
                          <th className="py-2 text-right">Bills Count</th>
                          <th className="py-2 text-right">Net Sales</th>
                          <th className="py-2 text-right">Total Billed</th>
                          <th className="py-2 text-right">Collected</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {initialOverview.dailyTrend.map((d) => (
                          <tr key={d.date} className="hover:bg-surface-sunken/50">
                            <td className="py-2 font-medium text-text">{d.date}</td>
                            <td className="py-2 text-right text-text-muted">{d.billsCount}</td>
                            <td className="py-2 text-right font-medium text-text">
                              {formatRupees(d.netSalesPaise)}
                            </td>
                            <td className="py-2 text-right font-semibold text-text">
                              {formatRupees(d.totalBilledPaise)}
                            </td>
                            <td className="py-2 text-right text-text font-medium">
                              {formatRupees(d.collectedPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: ITEMS & CATEGORIES */}
        <TabsContent value="items" className="space-y-6 pt-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Category Performance */}
            <Card className="lg:col-span-1">
              <CardHeader>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Layers className="size-5 text-primary" /> Category Revenue Share
                </CardTitle>
                <CardDescription>Sales distribution by menu category.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {initialItems.categories.length === 0 ? (
                  <p className="text-xs text-text-muted py-6 text-center">
                    No category sales recorded.
                  </p>
                ) : (
                  initialItems.categories.map((cat) => (
                    <div key={cat.categoryName} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-text">{cat.categoryName}</span>
                        <span className="font-medium text-text">
                          {formatRupees(cat.netPaise)} ({cat.sharePercent}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full bg-surface-sunken rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full"
                          style={{ width: `${cat.sharePercent}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-text-muted text-right">
                        {cat.quantitySold} units sold
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Top Selling Items Table */}
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <UtensilsCrossed className="size-5 text-primary" /> Top Performing Items
                </CardTitle>
                <CardDescription>Menu items ranked by net sales and volume.</CardDescription>
              </CardHeader>
              <CardContent>
                {initialItems.items.length === 0 ? (
                  <p className="text-xs text-text-muted py-8 text-center">
                    No item sales recorded.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b border-border text-text-muted font-medium">
                          <th className="py-2 w-8">#</th>
                          <th className="py-2">Item Name</th>
                          <th className="py-2">Variant</th>
                          <th className="py-2 text-right">Qty</th>
                          <th className="py-2 text-right">Gross</th>
                          <th className="py-2 text-right">Discount</th>
                          <th className="py-2 text-right">Net Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {initialItems.items.map((item, idx) => (
                          <tr
                            key={`${item.itemName}-${item.variantName}-${idx}`}
                            className="hover:bg-surface-sunken/50"
                          >
                            <td className="py-2 text-text-muted font-bold">{idx + 1}</td>
                            <td className="py-2 font-medium text-text">{item.itemName}</td>
                            <td className="py-2 text-text-muted">
                              {item.variantName || "Standard"}
                            </td>
                            <td className="py-2 text-right font-medium text-text">
                              {item.quantitySold}
                            </td>
                            <td className="py-2 text-right text-text-muted">
                              {formatRupees(item.grossPaise)}
                            </td>
                            <td className="py-2 text-right text-text-muted">
                              {formatRupees(item.discountPaise)}
                            </td>
                            <td className="py-2 text-right font-bold text-text">
                              {formatRupees(item.netPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 3: PAYMENT METHODS */}
        <TabsContent value="payments" className="space-y-6 pt-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {initialPayments.methods.map((method) => (
              <Card key={method.method}>
                <CardHeader className="pb-2">
                  <CardDescription className="uppercase tracking-wider font-semibold text-[11px]">
                    {method.method}
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold">
                    {formatRupees(method.amountPaise)}
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs space-y-1 text-text-muted">
                  <div className="flex justify-between">
                    <span>Transactions:</span>
                    <span className="font-medium text-text">{method.count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Share of Tender:</span>
                    <span className="font-semibold text-primary">{method.sharePercent}%</span>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <CreditCard className="size-5 text-primary" /> Tender Distribution
              </CardTitle>
              <CardDescription>Total collections across payment methods.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="h-4 w-full bg-surface-sunken rounded-full overflow-hidden flex">
                  {initialPayments.methods.map((m, idx) => {
                    const colors = [
                      "bg-success",
                      "bg-info",
                      "bg-warning",
                      "bg-purple-500",
                    ];
                    return (
                      <div
                        key={m.method}
                        className={cn("h-full transition-all", colors[idx % colors.length])}
                        style={{ width: `${m.sharePercent}%` }}
                        title={`${m.method.toUpperCase()}: ${m.sharePercent}%`}
                      />
                    );
                  })}
                </div>

                <div className="flex flex-wrap gap-4 pt-2 text-xs">
                  {initialPayments.methods.map((m, idx) => {
                    const bgColors = [
                      "bg-success",
                      "bg-info",
                      "bg-warning",
                      "bg-purple-500",
                    ];
                    return (
                      <div key={m.method} className="flex items-center gap-2">
                        <span
                          className={cn("size-2.5 rounded-full", bgColors[idx % bgColors.length])}
                        />
                        <span className="font-medium uppercase text-text">{m.method}:</span>
                        <span className="text-text-muted">
                          {formatRupees(m.amountPaise)} ({m.sharePercent}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: DISCOUNTS & VOIDS */}
        <TabsContent value="discounts" className="space-y-6 pt-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted font-medium">Percent Discounts</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialDiscounts.summary.percentDiscountsPaise)}
                </p>
                <span className="text-[11px] text-text-muted">
                  {initialDiscounts.summary.percentDiscountsCount} applied
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted font-medium">Amount Discounts</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialDiscounts.summary.amountDiscountsPaise)}
                </p>
                <span className="text-[11px] text-text-muted">
                  {initialDiscounts.summary.amountDiscountsCount} applied
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted font-medium">Comps (Complimentary)</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialDiscounts.summary.compsPaise)}
                </p>
                <span className="text-[11px] text-text-muted">
                  {plural(initialDiscounts.summary.compsCount, "comp item")}
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted font-medium">Item & Bill Voids</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(initialDiscounts.summary.voidsPaise)}
                </p>
                <span className="text-[11px] text-danger font-medium">
                  {plural(initialDiscounts.summary.voidsCount, "void")} logged
                </span>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <Percent className="size-5 text-primary" /> Adjustments & Voids Audit Log
              </CardTitle>
              <CardDescription>
                Detailed list of all price modifications, comps, and void actions with mandatory
                reasons.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {initialDiscounts.adjustments.length === 0 ? (
                <p className="text-xs text-text-muted py-8 text-center">
                  No discounts or voids recorded.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-border text-text-muted font-medium">
                        <th className="py-2">Date / Time</th>
                        <th className="py-2">Type</th>
                        <th className="py-2 text-right">Amount</th>
                        <th className="py-2">Reason</th>
                        <th className="py-2">Bill ID</th>
                        <th className="py-2">Applied By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {initialDiscounts.adjustments.map((adj) => (
                        <tr key={adj.id} className="hover:bg-surface-sunken/50">
                          <td className="py-2 text-text-muted whitespace-nowrap">
                            {new Date(adj.createdAt).toLocaleString("en-IN", {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-2">
                            <Badge tone="neutral" className="text-[10px] uppercase font-mono">
                              {adj.type.replace(/_/g, " ")}
                            </Badge>
                          </td>
                          <td className="py-2 text-right font-bold text-text">
                            {formatRupees(adj.amountPaise)}
                          </td>
                          <td className="py-2 font-medium text-text">{adj.reason}</td>
                          <td className="py-2 text-text-muted font-mono text-[11px]">
                            {adj.billId.slice(0, 8)}...
                          </td>
                          <td className="py-2 text-text-muted font-mono text-[11px]">
                            {adj.appliedById.slice(0, 8)}...
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <UnpaidClosures report={initialUnpaid} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5: DAILY CLOSE */}
        <TabsContent value="daily-close" className="flex flex-col gap-6 pt-4">
          {initialUnpaidDay.count > 0 ? (
            <Card>
              <CardContent className="p-4">
                <UnpaidClosures report={initialUnpaidDay} heading="Closed with money unpaid today" />
              </CardContent>
            </Card>
          ) : null}
          <DailyCloseWizard
            branchId={branchId}
            businessDate={businessDate}
            status={initialDailyClose}
            isAdmin={isAdmin}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
