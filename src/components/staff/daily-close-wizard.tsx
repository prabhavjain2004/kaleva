"use client";

import * as React from "react";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Lock, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { ActionForm } from "@/components/shared/action-form";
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
import { Input, Textarea } from "@/components/ui/input";
import type { DailyCloseView } from "@/modules/reports/client";
import { closeDayAction, reopenDayAction } from "@/app/(staff)/app/(shell)/reports/actions";

export type DailyCloseWizardProps = {
  branchId: string;
  businessDate: string;
  status: DailyCloseView;
  isAdmin: boolean;
};

function formatRupees(paise: number): string {
  return (
    "₹" +
    (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

export function DailyCloseWizard({
  branchId,
  businessDate,
  status,
  isAdmin,
}: DailyCloseWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [countedRupeesInput, setCountedRupeesInput] = useState<string>(
    status.countedCashPaise !== null
      ? (status.countedCashPaise / 100).toFixed(2)
      : (status.expectedCashPaise / 100).toFixed(2),
  );
  const [notes, setNotes] = useState<string>(status.notes ?? "");
  const [isReopenOpen, setIsReopenOpen] = useState(false);

  const parsedRupees = parseFloat(countedRupeesInput) || 0;
  const countedCashPaise = Math.round(parsedRupees * 100);
  const variancePaise = countedCashPaise - status.expectedCashPaise;

  // View for already closed day
  if (status.isClosed) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-success/10 text-success">
              <CheckCircle2 className="size-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold tracking-tight text-text">Business Day Closed</h3>
                <Badge
                  tone="success"
                  className="bg-success/10"
                >
                  Closed
                </Badge>
              </div>
              <p className="text-sm text-text-muted mt-1">
                Business date{" "}
                <strong className="font-semibold text-text">{status.businessDate}</strong> was
                formally signed off and closed.
              </p>
              {status.closedAt && (
                <p className="text-xs text-text-muted mt-0.5">
                  Closed on {new Date(status.closedAt).toLocaleString("en-IN")}
                </p>
              )}
            </div>
          </div>

          {isAdmin ? (
            <Dialog open={isReopenOpen} onOpenChange={setIsReopenOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  className="gap-2 border-warning/40 text-text hover:bg-warning/10"
                >
                  <RotateCcw className="size-4" />
                  Reopen Day (Admin)
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Reopen Business Day</DialogTitle>
                  <DialogDescription>
                    Reopening will restore this business day to open status, allowing cashiers to
                    modify or create bills for {status.businessDate}. An audit entry will be
                    permanently recorded.
                  </DialogDescription>
                </DialogHeader>

                <ActionForm
                  action={reopenDayAction}
                  submit="Confirm Reopen"
                  submitVariant="primary"
                  onSuccess={() => setIsReopenOpen(false)}
                >
                  <input type="hidden" name="branchId" value={branchId} />
                  <input type="hidden" name="businessDate" value={businessDate} />

                  <div className="space-y-4 my-2">
                    <label className="block text-sm font-medium text-text">
                      Reason for Reopening <span className="text-danger">*</span>
                    </label>
                    <Textarea
                      name="reason"
                      required
                      placeholder="e.g. Correct cashier drawer mistake or adjust split bill"
                      rows={3}
                    />
                  </div>
                </ActionForm>
              </DialogContent>
            </Dialog>
          ) : (
            <div className="text-xs text-text-muted italic flex items-center gap-1.5 bg-surface-sunken px-3 py-1.5 rounded-lg">
              <Lock className="size-3.5" />
              Reopening requires administrator privileges
            </div>
          )}
        </div>

        {/* Closed snapshot metrics */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Sales & Billing</CardDescription>
              <CardTitle className="text-2xl font-bold">
                {formatRupees(status.totalBilledPaise)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs space-y-1 text-text-muted">
              <div className="flex justify-between">
                <span>Total Bills:</span>
                <span className="font-medium text-text">{status.totalBillsCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Net Sales:</span>
                <span className="font-medium text-text">{formatRupees(status.netSalesPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>Taxes:</span>
                <span className="font-medium text-text">{formatRupees(status.taxesPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>Discounts:</span>
                <span className="font-medium text-text">{formatRupees(status.discountsPaise)}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Cash Reconciliation</CardDescription>
              <CardTitle className="text-2xl font-bold">
                {formatRupees(status.countedCashPaise ?? 0)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs space-y-1 text-text-muted">
              <div className="flex justify-between">
                <span>Expected Cash:</span>
                <span className="font-medium text-text">
                  {formatRupees(status.expectedCashPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Counted Cash:</span>
                <span className="font-medium text-text">
                  {formatRupees(status.countedCashPaise ?? 0)}
                </span>
              </div>
              <div className="flex justify-between items-center pt-1 border-t border-border">
                <span>Variance:</span>
                <span
                  className={cn(
                    "font-semibold px-2 py-0.5 rounded text-xs",
                    (status.variancePaise ?? 0) === 0
                      ? "bg-success/10 text-text"
                      : (status.variancePaise ?? 0) > 0
                        ? "bg-info/10 text-info"
                        : "bg-danger/10 text-danger",
                  )}
                >
                  {(status.variancePaise ?? 0) > 0 ? "+" : ""}
                  {formatRupees(status.variancePaise ?? 0)}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Dining & Open Sessions</CardDescription>
              <CardTitle className="text-2xl font-bold">
                {status.openSessionsCount === 0 ? "All Clear" : `${status.openSessionsCount} Open`}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs space-y-1 text-text-muted">
              <div className="flex justify-between">
                <span>Open Sessions at Close:</span>
                <span className="font-medium text-text">{status.openSessionsCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Unsettled Amount:</span>
                <span className="font-medium text-text">{formatRupees(status.unsettledPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>Written Off at Table Close:</span>
                <span className="font-medium text-text">{formatRupees(status.writtenOffPaise)}</span>
              </div>
              {status.notes && (
                <div className="pt-2 border-t border-border">
                  <span className="font-medium text-text block">Closing Notes:</span>
                  <p className="italic">{status.notes}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Active closing wizard
  return (
    <div className="space-y-6">
      {/* Stepper Progress */}
      <div className="flex items-center justify-between border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "flex size-8 items-center justify-center rounded-full text-sm font-semibold transition-colors",
              step === 1 ? "bg-primary text-on-primary" : "bg-surface-sunken text-text-muted",
            )}
          >
            1
          </div>
          <span className={cn("text-sm font-medium", step === 1 ? "text-text" : "text-text-muted")}>
            Review Day
          </span>

          <div className="h-px w-8 bg-border" />

          <div
            className={cn(
              "flex size-8 items-center justify-center rounded-full text-sm font-semibold transition-colors",
              step === 2 ? "bg-primary text-on-primary" : "bg-surface-sunken text-text-muted",
            )}
          >
            2
          </div>
          <span className={cn("text-sm font-medium", step === 2 ? "text-text" : "text-text-muted")}>
            Count Cash
          </span>

          <div className="h-px w-8 bg-border" />

          <div
            className={cn(
              "flex size-8 items-center justify-center rounded-full text-sm font-semibold transition-colors",
              step === 3 ? "bg-primary text-on-primary" : "bg-surface-sunken text-text-muted",
            )}
          >
            3
          </div>
          <span className={cn("text-sm font-medium", step === 3 ? "text-text" : "text-text-muted")}>
            Sign Off & Close
          </span>
        </div>

        <Badge tone="warning" className="bg-warning/10">
          Status: In Progress
        </Badge>
      </div>

      {/* Step 1: Review Totals & Open Sessions */}
      {step === 1 && (
        <div className="space-y-6 animate-fade-in">
          <div>
            <h3 className="text-lg font-semibold text-text">Step 1: Review Business Day Totals</h3>
            <p className="text-sm text-text-muted">
              Review all sales, bill totals, and active dining sessions for{" "}
              <strong>{businessDate}</strong> before reconciling the drawer.
            </p>
          </div>

          {status.openSessionsCount > 0 ? (
            <div className="rounded-xl border border-warning/40 bg-warning/5 p-4 flex items-start gap-3">
              <AlertTriangle className="size-5 text-warning shrink-0 mt-0.5" />
              <div>
                <h4 className="font-semibold text-text">
                  {status.openSessionsCount} Active Table Session
                  {status.openSessionsCount > 1 ? "s" : ""} Still Open
                </h4>
                <p className="text-sm text-text-muted mt-1">
                  There are active sessions with unsettled orders totaling{" "}
                  <strong>{formatRupees(status.unsettledPaise)}</strong>. It is strongly recommended
                  to settle or void open orders before completing the day close.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-success/40 bg-success/5 p-4 flex items-center gap-3">
              <CheckCircle2 className="size-5 text-success shrink-0" />
              <p className="text-sm text-text font-medium">
                All dining tables and guest sessions have been settled for this business day.
              </p>
            </div>
          )}

          {status.writtenOffPaise > 0 ? (
            <p className="rounded-xl border border-border bg-surface-sunken p-3 text-sm text-text">
              <strong>{formatRupees(status.writtenOffPaise)}</strong> was written off today when tables were closed with food
              served and not paid for. It is part of Total Billed, and not in the cash drawer.
            </p>
          ) : null}

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted">Total Billed</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(status.totalBilledPaise)}
                </p>
                <span className="text-xs text-text-muted">
                  {status.totalBillsCount} issued bills
                </span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted">Net Sales</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(status.netSalesPaise)}
                </p>
                <span className="text-xs text-text-muted">Food & beverage revenue</span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted">Taxes & Charges</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(status.taxesPaise + status.serviceChargePaise)}
                </p>
                <span className="text-xs text-text-muted">GST & service charge</span>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <span className="text-xs text-text-muted">Discounts Given</span>
                <p className="text-xl font-bold text-text mt-1">
                  {formatRupees(status.discountsPaise)}
                </p>
                <span className="text-xs text-text-muted">Promos, comps & voids</span>
              </CardContent>
            </Card>
          </div>

          <div className="flex justify-end pt-4">
            <Button onClick={() => setStep(2)} className="gap-2">
              Next: Count Cash Drawer <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Cash Count & Variance */}
      {step === 2 && (
        <div className="space-y-6 animate-fade-in">
          <div>
            <h3 className="text-lg font-semibold text-text">
              Step 2: Physical Cash Reconciliation
            </h3>
            <p className="text-sm text-text-muted">
              Count all physical cash and notes in the cash register drawer. Kaleva calculates
              expected cash from settled cash bills minus cash refunds.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card className="bg-surface-sunken">
              <CardHeader className="pb-2">
                <CardDescription>Expected System Cash</CardDescription>
                <CardTitle className="text-3xl font-extrabold text-primary">
                  {formatRupees(status.expectedCashPaise)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-text-muted">
                Calculated from all cash tender collections minus cash refunds recorded today.
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Physical Counted Cash (₹)</CardDescription>
                <div className="mt-1">
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={countedRupeesInput}
                    onChange={(e) => setCountedRupeesInput(e.target.value)}
                    className="text-2xl font-bold h-12"
                    placeholder="0.00"
                    autoFocus
                  />
                </div>
              </CardHeader>
              <CardContent className="text-xs text-text-muted">
                Enter total physical currency counted in register.
              </CardContent>
            </Card>

            <Card
              className={cn(
                "border",
                variancePaise === 0
                  ? "border-success/40 bg-success/5"
                  : variancePaise > 0
                    ? "border-info/40 bg-info/5"
                    : "border-danger/40 bg-danger/5",
              )}
            >
              <CardHeader className="pb-2">
                <CardDescription>Calculated Variance</CardDescription>
                <CardTitle
                  className={cn(
                    "text-3xl font-extrabold",
                    variancePaise === 0
                      ? "text-text"
                      : variancePaise > 0
                        ? "text-info"
                        : "text-danger",
                  )}
                >
                  {variancePaise > 0 ? "+" : ""}
                  {formatRupees(variancePaise)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs font-medium">
                {variancePaise === 0 && "Drawer is perfectly balanced with zero variance."}
                {variancePaise > 0 && "Drawer has a cash surplus (+)."}
                {variancePaise < 0 && "Drawer has a cash shortage (-)."}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-text">
              Closing Notes & Discrepancy Explanation (Optional)
            </label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Explain any variance or add notes for the manager/auditor..."
              rows={3}
            />
          </div>

          <div className="flex justify-between pt-4">
            <Button variant="outline" onClick={() => setStep(1)} className="gap-2">
              <ArrowLeft className="size-4" /> Back
            </Button>
            <Button onClick={() => setStep(3)} className="gap-2">
              Next: Review & Sign Off <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Sign Off & Close */}
      {step === 3 && (
        <div className="space-y-6 animate-fade-in">
          <div>
            <h3 className="text-lg font-semibold text-text">
              Step 3: Formal Day Closing & Sign Off
            </h3>
            <p className="text-sm text-text-muted">
              Confirm your final totals below. Once closed, the business day is locked for this
              outlet.
            </p>
          </div>

          <Card className="border-border">
            <CardHeader>
              <CardTitle className="text-base font-semibold">
                Closing Summary for {businessDate}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Total Billed:</span>
                <span className="font-semibold text-text">
                  {formatRupees(status.totalBilledPaise)} ({status.totalBillsCount} bills)
                </span>
              </div>
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Expected Drawer Cash:</span>
                <span className="font-semibold text-text">
                  {formatRupees(status.expectedCashPaise)}
                </span>
              </div>
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Physical Counted Cash:</span>
                <span className="font-semibold text-text">{formatRupees(countedCashPaise)}</span>
              </div>
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Variance:</span>
                <span
                  className={cn(
                    "font-bold",
                    variancePaise === 0
                      ? "text-text"
                      : variancePaise > 0
                        ? "text-info"
                        : "text-danger",
                  )}
                >
                  {variancePaise > 0 ? "+" : ""}
                  {formatRupees(variancePaise)}
                </span>
              </div>
              {status.writtenOffPaise > 0 ? (
                <div className="flex justify-between border-b border-border pb-2">
                  <span className="text-text-muted">Written off at table close:</span>
                  <span className="font-medium text-text">{formatRupees(status.writtenOffPaise)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-b border-border pb-2">
                <span className="text-text-muted">Open Tables at Close:</span>
                <span
                  className={cn(
                    "font-medium",
                    status.openSessionsCount > 0 ? "text-text font-semibold" : "text-text",
                  )}
                >
                  {status.openSessionsCount} ({formatRupees(status.unsettledPaise)} unsettled)
                </span>
              </div>
              {notes && (
                <div className="pt-1">
                  <span className="text-text-muted block text-xs">Notes:</span>
                  <p className="italic text-text mt-0.5">{notes}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <ActionForm
            action={closeDayAction}
            submit="Formally Close Business Day"
            submitVariant="primary"
          >
            <input type="hidden" name="branchId" value={branchId} />
            <input type="hidden" name="businessDate" value={businessDate} />
            <input type="hidden" name="countedCashPaise" value={countedCashPaise} />
            <input type="hidden" name="notes" value={notes} />

            <div className="flex justify-between pt-4">
              <Button type="button" variant="outline" onClick={() => setStep(2)} className="gap-2">
                <ArrowLeft className="size-4" /> Back to Cash Count
              </Button>
            </div>
          </ActionForm>
        </div>
      )}
    </div>
  );
}
