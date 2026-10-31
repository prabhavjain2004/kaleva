"use client";

import * as React from "react";
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Lock,
  Minus,
  Percent,
  Printer,
  QrCode,
  RotateCcw,
  Split,
  Tag,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { MoneyText } from "@/components/shared/money-text";
import { IDLE } from "@/lib/http/action";
import type { BillDetailView } from "@/modules/billing/client";
import {
  applyDiscountAction,
  compBillLineAction,
  issueRefundAction,
  recordPaymentAction,
  splitBillAction,
  createPayLinkAction,
  voidBillAction,
  voidBillLineAction,
} from "@/app/(staff)/app/(shell)/billing/actions";
import { applyCouponAction, linkBillAction } from "@/app/(staff)/app/(shell)/guests/actions";

export type BillScreenProps = {
  bill: BillDetailView;
  tableLabel?: string;
  pendingOrdersCount?: number;
  userDiscountLimitPercent?: number;
  receiptToken?: string | null;
  /** Online payment (Tech_8.4): whether it is switched on, and how earlier attempts on this bill ended. */
  online?: {
    available: boolean;
    attempts: { id: string; status: string; amountPaise: number; failureReason: string | null }[];
  };
  /** Guests a paid bill can be attached to (Tech_9.4.2). Empty when the person cannot manage guests. */
  guests?: { id: string; name: string; maskedPhone: string }[];
};

const DISCOUNT_REASONS = [
  "Manager goodwill",
  "Service delay compensation",
  "Promotional offer",
  "Regular patron",
  "Food quality issue",
  "Staff meal",
];

const REFUND_REASONS = [
  "Customer charged twice",
  "Wrong dish billed",
  "Guest returned food",
  "Billing system error",
];

export function BillScreen({
  bill,
  tableLabel = "Table",
  pendingOrdersCount = 0,
  userDiscountLimitPercent = 10,
  receiptToken,
  online,
  guests = [],
}: BillScreenProps) {
  // Dialog states
  const [paymentOpen, setPaymentOpen] = React.useState(false);
  const [discountOpen, setDiscountOpen] = React.useState(false);
  const [splitOpen, setSplitOpen] = React.useState(false);
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const [refundOpen, setRefundOpen] = React.useState(false);
  const [voidLineId, setVoidLineId] = React.useState<string | null>(null);
  const [compLineId, setCompLineId] = React.useState<string | null>(null);
  const [voidBillOpen, setVoidBillOpen] = React.useState(false);
  const [couponCode, setCouponCode] = React.useState("");
  const [note, setNote] = React.useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [guestId, setGuestId] = React.useState("");
  const [payLinkOpen, setPayLinkOpen] = React.useState(false);
  const [payLink, setPayLink] = React.useState<string | null>(null);
  const [payLinkError, setPayLinkError] = React.useState<string | null>(null);

  // Form states
  const [paymentMethod, setPaymentMethod] = React.useState<
    "cash" | "upi_manual" | "card_manual" | "other"
  >("cash");
  const [paymentAmountRupees, setPaymentAmountRupees] = React.useState(
    (bill.duePaise / 100).toFixed(2),
  );
  const [tenderedRupees, setTenderedRupees] = React.useState("");
  const [paymentReference, setPaymentReference] = React.useState("");

  const [discountType, setDiscountType] = React.useState<"percent" | "amount">("percent");
  const [discountValue, setDiscountValue] = React.useState("10");
  const [discountReason, setDiscountReason] = React.useState(DISCOUNT_REASONS[0]!);
  const [approverEmail, setApproverEmail] = React.useState("");
  const [approverPassword, setApproverPassword] = React.useState("");
  const [discountError, setDiscountError] = React.useState<string | null>(null);

  const [splitParts, setSplitParts] = React.useState("2");

  const [refundAmountRupees, setRefundAmountRupees] = React.useState(
    ((bill.paidPaise - bill.refundedPaise) / 100).toFixed(2),
  );
  const [refundReason, setRefundReason] = React.useState(REFUND_REASONS[0]!);
  const [refundNotes, setRefundNotes] = React.useState("");

  const [lineReason, setLineReason] = React.useState("Customer requested");
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  // Computed payment calculations
  const parsedPayAmountPaise = Math.round((parseFloat(paymentAmountRupees) || 0) * 100);
  const parsedTenderedPaise = Math.round((parseFloat(tenderedRupees) || 0) * 100);
  const cashChangePaise =
    paymentMethod === "cash" && parsedTenderedPaise > parsedPayAmountPaise
      ? parsedTenderedPaise - parsedPayAmountPaise
      : 0;

  // Discount limit verification
  const isPercent = discountType === "percent";
  const numValue = parseFloat(discountValue) || 0;
  const effectivePercent = isPercent
    ? numValue
    : bill.subtotalPaise > 0
      ? (numValue * 100 * 100) / bill.subtotalPaise
      : 0;
  const needsManagerApproval = effectivePercent > userDiscountLimitPercent;

  // Handlers
  const handleRecordPayment = async () => {
    if (parsedPayAmountPaise <= 0) return;
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("method", paymentMethod);
      fd.set("amountPaise", String(parsedPayAmountPaise));
      if (paymentMethod === "cash" && parsedTenderedPaise > 0) {
        fd.set("tenderedPaise", String(parsedTenderedPaise));
      }
      if (paymentReference.trim()) {
        fd.set("reference", paymentReference.trim());
      }
      fd.set(
        "idempotencyKey",
        `pay-${bill.id}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      );

      await recordPaymentAction({ status: "idle" }, fd);
      setPaymentOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyDiscount = async () => {
    if (numValue <= 0) return;
    setIsSubmitting(true);
    setDiscountError(null);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("type", discountType);
      if (discountType === "percent") {
        fd.set("percentBp", String(Math.round(numValue * 100)));
      } else {
        fd.set("amountPaise", String(Math.round(numValue * 100)));
      }
      fd.set("reason", discountReason);
      if (needsManagerApproval) {
        fd.set("approverEmail", approverEmail.trim());
        fd.set("approverPassword", approverPassword);
      }
      const res = await applyDiscountAction(IDLE, fd);
      if (res.status === "error") {
        // Keep the dialog open so the cashier can fix it or ask the manager to try again.
        setDiscountError(res.message);
        setApproverPassword("");
        return;
      }
      setDiscountOpen(false);
      setApproverEmail("");
      setApproverPassword("");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompLine = async () => {
    if (!compLineId) return;
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("lineId", compLineId);
      fd.set("reason", lineReason);
      await compBillLineAction(IDLE, fd);
      setCompLineId(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVoidLine = async () => {
    if (!voidLineId) return;
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("lineId", voidLineId);
      fd.set("reason", lineReason);
      await voidBillLineAction(IDLE, fd);
      setVoidLineId(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleApplyCoupon = async () => {
    setIsSubmitting(true);
    setNote(null);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("code", couponCode);
      const res = await applyCouponAction({ status: "idle" }, fd);
      if (res.status === "ok") {
        setNote({ tone: "ok", text: res.message ?? "Coupon applied." });
        setCouponCode("");
      } else if (res.status === "error") {
        setNote({ tone: "error", text: res.message });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAttachGuest = async () => {
    if (!guestId) return;
    setIsSubmitting(true);
    setNote(null);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("customerId", guestId);
      const res = await linkBillAction({ status: "idle" }, fd);
      if (res.status === "ok") setNote({ tone: "ok", text: res.message ?? "Attached." });
      else if (res.status === "error") setNote({ tone: "error", text: res.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreatePayLink = async () => {
    setIsSubmitting(true);
    setPayLinkError(null);
    setPayLink(null);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      const res = await createPayLinkAction({ status: "idle" }, fd);
      if (res.status === "ok") setPayLink(res.data?.url ?? null);
      else if (res.status === "error") setPayLinkError(res.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVoidBill = async () => {
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("reason", lineReason);
      await voidBillAction(IDLE, fd);
      setVoidBillOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleIssueRefund = async () => {
    const refundPaise = Math.round((parseFloat(refundAmountRupees) || 0) * 100);
    if (refundPaise <= 0) return;
    setIsSubmitting(true);
    try {
      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("amountPaise", String(refundPaise));
      fd.set("reason", refundReason);
      if (refundNotes.trim()) fd.set("notes", refundNotes.trim());
      const res = await issueRefundAction({ status: "idle" }, fd);
      if (res.status === "error") {
        setNote({ tone: "error", text: res.message });
      } else {
        setRefundOpen(false);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSplitBill = async () => {
    const partsCount = parseInt(splitParts, 10) || 2;
    if (partsCount < 2) return;
    setIsSubmitting(true);
    try {
      // Split total evenly across parts
      const partAmount = Math.floor(bill.totalPaise / partsCount);
      const remainder = bill.totalPaise - partAmount * partsCount;
      const splitsArray = Array.from({ length: partsCount }, (_, i) => ({
        splitType: "by_amount" as const,
        label: `Part ${i + 1}`,
        amountPaise: i === 0 ? partAmount + remainder : partAmount,
      }));

      const fd = new FormData();
      fd.set("billId", bill.id);
      fd.set("splits", JSON.stringify(splitsArray));
      await splitBillAction(IDLE, fd);
      setSplitOpen(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyReceiptLink = () => {
    if (!receiptToken) return;
    const url = `${window.location.origin}/r/${receiptToken}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">
            {tableLabel} · Bill #{bill.billNumber}
          </h1>
          {bill.invoiceNumber ? (
            <Badge tone="neutral" className="font-mono text-xs">
              {bill.invoiceNumber}
            </Badge>
          ) : null}
          <Badge
            tone={
              bill.status === "paid"
                ? "success"
                : bill.status === "partially_paid"
                  ? "primary"
                  : bill.status === "void"
                    ? "danger"
                    : "neutral"
            }
            className="capitalize"
          >
            {bill.status === "partially_paid" ? "Part paid" : bill.status}
          </Badge>
          {bill.refundedPaise > 0 ? (
            <Badge tone="warning">
              {bill.refundedPaise >= bill.paidPaise ? "Refunded" : "Part refunded"}
            </Badge>
          ) : null}
          {bill.frozenAt ? (
            <Badge tone="neutral" className="flex items-center gap-1">
              <Lock className="h-3 w-3" />
              <span>Frozen</span>
            </Badge>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {bill.status === "paid" && receiptToken ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setReceiptOpen(true)}>
                <Printer className="mr-1.5 h-4 w-4" />
                Print Receipt
              </Button>
            </>
          ) : null}
          {bill.status === "open" && bill.paidPaise === 0 ? (
            <Button
              variant="outline"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => {
                setLineReason("Guest walked out");
                setVoidBillOpen(true);
              }}
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              Void Bill
            </Button>
          ) : null}
        </div>
      </div>

      {/* 2. Warnings Banner */}
      {pendingOrdersCount > 0 ? (
        <div className="flex items-center gap-3 rounded-(--card-radius) border border-warning/30 bg-warning/10 p-4 text-warning">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">
            {pendingOrdersCount} order is still waiting for confirmation. Confirm or decline it
            before closing this table.
          </p>
        </div>
      ) : null}

      {online?.attempts?.some((a) => a.status === "refund_needed") ? (
        <div className="flex items-start gap-3 rounded-(--card-radius) border border-danger/30 bg-danger/10 p-4 text-danger">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="flex flex-col gap-1 text-sm">
            <p className="font-medium">A guest paid online but the payment could not be recorded. Refund it at the payment gateway.</p>
            {online.attempts
              .filter((a) => a.status === "refund_needed")
              .map((a) => (
                <p key={a.id}>
                  <MoneyText paise={a.amountPaise} />
                  {a.failureReason ? `: ${a.failureReason}` : null}
                </p>
              ))}
          </div>
        </div>
      ) : null}

      {/* 3. Main Two-Column Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Itemised Lines & Charges Breakdown (8 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base font-semibold">Itemised Bill</CardTitle>
              <span className="text-xs text-text-muted">
                {bill.lines.length} {bill.lines.length === 1 ? "item" : "items"}
              </span>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              {bill.lines.length === 0 ? (
                <p className="py-8 text-center text-sm text-text-muted">
                  No confirmed items on this bill yet.
                </p>
              ) : (
                bill.lines.map((line) => {
                  const isVoid = line.status === "voided";
                  const isComp = line.status === "comped";

                  return (
                    <div key={line.id} className="flex items-start justify-between py-3">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 min-w-6 text-sm font-semibold text-text-muted">
                          {line.quantity}×
                        </span>
                        <div>
                          <p
                            className={`text-sm font-medium ${isVoid ? "line-through text-text-muted" : ""}`}
                          >
                            {line.itemName} ({line.variantName})
                          </p>
                          {line.modifiers && line.modifiers.length > 0 ? (
                            <p className="text-xs text-text-muted">
                              {line.modifiers.map((m) => `+ ${m.name}`).join(", ")}
                            </p>
                          ) : null}
                          {isComp ? (
                            <Badge tone="success" className="mt-1 text-xs">
                              Complimentary ({line.adjustmentReason || "Staff Comp"})
                            </Badge>
                          ) : null}
                          {isVoid ? (
                            <Badge tone="danger" className="mt-1 text-xs">
                              Voided ({line.adjustmentReason || "Void"})
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <MoneyText
                            paise={isVoid ? 0 : line.netPaise}
                            className={`text-sm font-medium ${isVoid ? "line-through text-text-muted" : ""}`}
                          />
                          {line.discountPaise > 0 && !isVoid ? (
                            <p className="text-xs text-success">
                              -<MoneyText paise={line.discountPaise} />
                            </p>
                          ) : null}
                        </div>

                        {/* Line Actions (only when bill not frozen and line is active) */}
                        {!bill.frozenAt && line.status === "active" ? (
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs"
                              onClick={() => {
                                setLineReason("Manager goodwill");
                                setCompLineId(line.id);
                              }}
                              title="Comp item"
                            >
                              Comp
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2 text-xs text-danger hover:bg-danger/10"
                              onClick={() => {
                                setLineReason("Accidental order");
                                setVoidLineId(line.id);
                              }}
                              title="Void item"
                            >
                              Void
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>

          {/* Charges and Tax Breakup Card */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold">Charges Breakdown</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5 text-sm">
              <div className="flex justify-between text-text-muted">
                <span>Subtotal</span>
                <MoneyText paise={bill.subtotalPaise} />
              </div>

              {bill.discountPaise > 0 ? (
                <div className="flex justify-between text-success">
                  <span className="flex items-center gap-1">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Discounts</span>
                  </span>
                  <span>
                    -<MoneyText paise={bill.discountPaise} />
                  </span>
                </div>
              ) : null}

              {bill.serviceChargePaise > 0 ? (
                <div className="flex justify-between text-text-muted">
                  <span>Service charge</span>
                  <MoneyText paise={bill.serviceChargePaise} />
                </div>
              ) : null}

              {bill.taxBreakup && bill.taxBreakup.length > 0 ? (
                bill.taxBreakup.map((t) => (
                  <div
                    key={`${t.rateName}-${t.rateBp}`}
                    className="flex justify-between text-text-muted"
                  >
                    <span>
                      {t.rateName} ({(t.rateBp / 100).toFixed(1)}%)
                    </span>
                    <MoneyText paise={t.taxPaise} />
                  </div>
                ))
              ) : (
                <div className="flex justify-between text-text-muted">
                  <span>Taxes</span>
                  <MoneyText paise={bill.taxTotalPaise} />
                </div>
              )}

              {bill.roundOffPaise !== 0 ? (
                <div className="flex justify-between text-text-muted">
                  <span>Round off</span>
                  <MoneyText paise={bill.roundOffPaise} />
                </div>
              ) : null}

              <div className="mt-2 flex justify-between border-t border-border pt-3 text-base font-bold">
                <span>Total Amount</span>
                <MoneyText paise={bill.totalPaise} />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Totals & Cashier Action Panel (4 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          <Card className="sticky top-20 border-primary/20 bg-surface">
            <CardHeader className="pb-4">
              <CardTitle className="text-lg font-bold">Bill Summary</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="rounded-(--card-radius) bg-surface-muted/50 p-4">
                <div className="flex justify-between py-1 text-sm text-text-muted">
                  <span>Total Bill:</span>
                  <MoneyText paise={bill.totalPaise} className="font-semibold" />
                </div>
                <div className="flex justify-between py-1 text-sm text-text-muted">
                  <span>Paid:</span>
                  <MoneyText paise={bill.paidPaise} className="font-semibold text-success" />
                </div>
                {bill.refundedPaise > 0 ? (
                  <div className="flex justify-between py-1 text-sm text-text-muted">
                    <span>Refunded:</span>
                    <MoneyText paise={bill.refundedPaise} className="font-semibold text-danger" />
                  </div>
                ) : null}
                <div className="mt-2 flex justify-between border-t border-border pt-2 text-lg font-bold">
                  <span>Amount Due:</span>
                  <MoneyText paise={bill.duePaise} className="text-primary" />
                </div>
              </div>

              {/* Main Cashier Actions */}
              <div className="flex flex-col gap-2.5">
                {bill.duePaise > 0 ? (
                  <Button
                    size="lg"
                    className="w-full text-base font-semibold"
                    onClick={() => {
                      setPaymentAmountRupees((bill.duePaise / 100).toFixed(2));
                      setPaymentOpen(true);
                    }}
                  >
                    <Banknote className="mr-2 h-5 w-5" />
                    Record Payment
                  </Button>
                ) : (
                  <div className="flex items-center justify-center gap-2 rounded-(--button-radius) bg-success/10 p-3 text-sm font-semibold text-success">
                    <CheckCircle2 className="h-5 w-5" />
                    <span>Paid in full · Table closed</span>
                  </div>
                )}

                {bill.duePaise > 0 && !bill.frozenAt ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" onClick={() => {
                      setDiscountError(null);
                      setDiscountOpen(true);
                    }}>
                      <Tag className="mr-1.5 h-4 w-4" />
                      Discount
                    </Button>
                    <Button variant="outline" onClick={() => setSplitOpen(true)}>
                      <Split className="mr-1.5 h-4 w-4" />
                      Split Bill
                    </Button>
                    {online?.available ? (
                      <Button
                        variant="outline"
                        className="col-span-2"
                        onClick={() => {
                          setPayLinkOpen(true);
                          void handleCreatePayLink();
                        }}
                      >
                        <CreditCard className="mr-1.5 h-4 w-4" />
                        Pay online
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {bill.paidPaise > 0 ? (
                  <Button variant="outline" onClick={() => setRefundOpen(true)}>
                    <RotateCcw className="mr-1.5 h-4 w-4" />
                    Make Correction / Refund
                  </Button>
                ) : null}

                {receiptToken ? (
                  <Button variant="secondary" onClick={() => setReceiptOpen(true)}>
                    <Printer className="mr-1.5 h-4 w-4" />
                    Thermal Receipt
                  </Button>
                ) : null}

                {bill.status === "paid" && guests.length > 0 ? (
                  <div className="flex flex-col gap-2 border-t border-border pt-3">
                    <label htmlFor="attach-guest" className="text-xs font-semibold text-text-muted">
                      Attach this visit to a guest
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="attach-guest"
                        value={guestId}
                        onChange={(e) => setGuestId(e.target.value)}
                        className="h-(--input-height) min-w-0 flex-1 rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
                      >
                        <option value="">Choose a guest</option>
                        {guests.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} {g.maskedPhone}
                          </option>
                        ))}
                      </select>
                      <Button type="button" variant="outline" onClick={handleAttachGuest} disabled={isSubmitting || !guestId}>
                        Attach
                      </Button>
                    </div>
                  </div>
                ) : null}

                {note ? (
                  <p role="status" className={note.tone === "error" ? "text-sm text-danger" : "text-sm text-text-muted"}>
                    {note.text}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 4. Payment Sheet / Dialog */}
      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Record Payment</DialogTitle>
            <DialogDescription>
              Collect payment and settle {tableLabel}&apos;s bill.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 py-3">
            {/* Payment Method Chips */}
            <div className="grid grid-cols-4 gap-2">
              {[
                { id: "cash", label: "Cash", icon: Banknote },
                { id: "upi_manual", label: "UPI", icon: QrCode },
                { id: "card_manual", label: "Card", icon: CreditCard },
                { id: "other", label: "Other", icon: Check },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id as never)}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-(--button-radius) border p-2.5 text-xs font-medium transition-colors ${
                    paymentMethod === id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border hover:bg-surface-muted"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Payment Amount */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Amount to Record (₹)</label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={(bill.duePaise / 100).toFixed(2)}
                value={paymentAmountRupees}
                onChange={(e) => setPaymentAmountRupees(e.target.value)}
                placeholder="0.00"
                className="font-mono text-lg"
              />
              {parsedPayAmountPaise < bill.duePaise ? (
                <p className="text-xs text-text-muted">
                  ₹{paymentAmountRupees} will be recorded. ₹
                  {((bill.duePaise - parsedPayAmountPaise) / 100).toFixed(2)} will still be due.
                </p>
              ) : null}
            </div>

            {/* Cash Received & Change Calculator */}
            {paymentMethod === "cash" ? (
              <div className="flex flex-col gap-1.5 rounded-(--card-radius) border border-border p-3">
                <label className="text-xs font-semibold text-text-muted">
                  Cash Received from Guest (₹)
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={tenderedRupees}
                  onChange={(e) => setTenderedRupees(e.target.value)}
                  placeholder="e.g. 1000"
                  className="font-mono text-base"
                />
                {cashChangePaise > 0 ? (
                  <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
                    <span className="text-xs font-semibold text-text-muted">Change to Return:</span>
                    <MoneyText paise={cashChangePaise} className="text-xl font-bold text-success" />
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-muted">
                  Reference / Transaction ID (Optional)
                </label>
                <Input
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="e.g. UPI Ref / Last 4 digits"
                />
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPaymentOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleRecordPayment}
              disabled={isSubmitting || parsedPayAmountPaise <= 0}
            >
              {isSubmitting ? "Saving…" : "Record Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 5. Discount Modal */}
      <Dialog open={discountOpen} onOpenChange={setDiscountOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Add Discount</DialogTitle>
            <DialogDescription>Apply a discount to the entire bill.</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 py-3">
            <div className="flex flex-col gap-2 border-b border-border pb-3">
              <label htmlFor="coupon-code" className="text-xs font-semibold text-text-muted">
                Coupon code
              </label>
              <div className="flex gap-2">
                <Input
                  id="coupon-code"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="DIWALI10"
                  autoCapitalize="characters"
                />
                <Button type="button" variant="outline" onClick={handleApplyCoupon} disabled={isSubmitting || !couponCode.trim()}>
                  Apply coupon
                </Button>
              </div>
            </div>

            {/* Type toggle */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={discountType === "percent" ? "primary" : "outline"}
                size="sm"
                onClick={() => setDiscountType("percent")}
              >
                <Percent className="mr-1.5 h-4 w-4" /> Percentage
              </Button>
              <Button
                type="button"
                variant={discountType === "amount" ? "primary" : "outline"}
                size="sm"
                onClick={() => setDiscountType("amount")}
              >
                <Minus className="mr-1.5 h-4 w-4" /> Fixed Amount (₹)
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">
                {discountType === "percent" ? "Discount Percentage (%)" : "Discount Amount (₹)"}
              </label>
              <Input
                type="number"
                min="0.1"
                step={discountType === "percent" ? "0.5" : "1"}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder="10"
              />
              <p className="text-xs text-text-muted">
                Your limit: up to {userDiscountLimitPercent}%.
              </p>
            </div>

            {/* Manager approval alert when above limit */}
            {needsManagerApproval ? (
              <div className="flex flex-col gap-2 rounded-(--card-radius) border border-warning/30 bg-warning/10 p-3 text-warning">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0" />
                  <span className="text-xs font-semibold">Manager approval required</span>
                </div>
                <p className="text-xs">
                  This discount exceeds your {userDiscountLimitPercent}% limit. A manager must sign in
                  here with their own email and password to approve it.
                </p>
                <Input
                  type="email"
                  autoComplete="off"
                  placeholder="Manager email"
                  value={approverEmail}
                  onChange={(e) => setApproverEmail(e.target.value)}
                  className="bg-surface text-foreground"
                />
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder="Manager password"
                  value={approverPassword}
                  onChange={(e) => setApproverPassword(e.target.value)}
                  className="bg-surface text-foreground"
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Reason</label>
              <select
                className="rounded-(--button-radius) border border-border bg-surface px-3 py-2 text-sm"
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
              >
                {DISCOUNT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            {discountError ? (
              <p role="alert" className="text-sm text-danger">
                {discountError}
              </p>
            ) : null}

            <p className="text-xs text-text-muted">
              Note: This discount will be recorded in the immutable audit log.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDiscountOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleApplyDiscount}
              disabled={
                isSubmitting ||
                numValue <= 0 ||
                (needsManagerApproval && (!approverEmail.trim() || !approverPassword))
              }
            >
              {isSubmitting ? "Applying…" : "Apply Discount"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 6. Split Bill Modal */}
      <Dialog open={splitOpen} onOpenChange={setSplitOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Split Bill</DialogTitle>
            <DialogDescription>
              Divide the total of <MoneyText paise={bill.totalPaise} /> across multiple payments.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 py-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Number of Equal Parts</label>
              <Input
                type="number"
                min="2"
                max="10"
                value={splitParts}
                onChange={(e) => setSplitParts(e.target.value)}
              />
              <p className="text-xs text-text-muted">
                Each person pays ~
                <MoneyText paise={Math.round(bill.totalPaise / (parseInt(splitParts, 10) || 2))} />.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setSplitOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSplitBill} disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create Splits"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 7. Refund Modal */}
      <Dialog open={refundOpen} onOpenChange={setRefundOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Issue Refund / Correction</DialogTitle>
            <DialogDescription>
              Record an adjustment on this settled bill. The original bill totals will remain
              untouched.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 py-3">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Refund Amount (₹)</label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={((bill.paidPaise - bill.refundedPaise) / 100).toFixed(2)}
                value={refundAmountRupees}
                onChange={(e) => setRefundAmountRupees(e.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Reason</label>
              <select
                className="rounded-(--button-radius) border border-border bg-surface px-3 py-2 text-sm"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              >
                {REFUND_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-text-muted">Notes (Optional)</label>
              <Input
                placeholder="Additional audit context"
                value={refundNotes}
                onChange={(e) => setRefundNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleIssueRefund} disabled={isSubmitting}>
              {isSubmitting ? "Refunding…" : "Issue Refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 8. Comp Item Dialog */}
      <Dialog open={compLineId !== null} onOpenChange={(open) => !open && setCompLineId(null)}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>Comp Dish</DialogTitle>
            <DialogDescription>Mark this dish as complimentary (100% off).</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="text-xs font-semibold text-text-muted">Reason</label>
            <Input
              value={lineReason}
              onChange={(e) => setLineReason(e.target.value)}
              placeholder="e.g. Manager goodwill"
              className="mt-1"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompLineId(null)}>
              Cancel
            </Button>
            <Button onClick={handleCompLine} disabled={isSubmitting}>
              Confirm Comp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 9. Void Item Dialog */}
      <Dialog open={voidLineId !== null} onOpenChange={(open) => !open && setVoidLineId(null)}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>Void Dish</DialogTitle>
            <DialogDescription>Remove this dish from the bill.</DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label className="text-xs font-semibold text-text-muted">Reason</label>
            <Input
              value={lineReason}
              onChange={(e) => setLineReason(e.target.value)}
              placeholder="e.g. Accidental order"
              className="mt-1"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidLineId(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleVoidLine} disabled={isSubmitting}>
              Confirm Void
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 9a. Pay online: a link the guest opens on their phone */}
      <Dialog open={payLinkOpen} onOpenChange={setPayLinkOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Pay online</DialogTitle>
            <DialogDescription>
              Show the guest this link. They pay on their phone. The bill is marked paid only when
              the payment is confirmed, not when they return to the page.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 py-2">
            {payLinkError ? (
              <p role="alert" className="text-sm text-danger">
                {payLinkError}
              </p>
            ) : payLink ? (
              <>
                <label htmlFor="pay-link" className="text-xs font-semibold text-text-muted">
                  Payment link
                </label>
                <Input
                  id="pay-link"
                  readOnly
                  value={payLink}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <p className="text-xs text-text-muted">The link works for 30 minutes.</p>
              </>
            ) : (
              <p className="text-sm text-text-muted">Preparing the link</p>
            )}
            {online?.attempts?.length ? (
              <ul className="flex flex-col gap-1 border-t border-border pt-3 text-xs">
                {online.attempts.map((a) => (
                  <li key={a.id}>
                    <span className="font-medium capitalize">{a.status.replace("_", " ")}</span>{" "}
                    <MoneyText paise={a.amountPaise} />
                    {a.failureReason ? (
                      <span className="text-danger">: {a.failureReason}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayLinkOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 9b. Void Bill Dialog */}
      <Dialog open={voidBillOpen} onOpenChange={setVoidBillOpen}>
        <DialogContent className="sm:max-w-[380px]">
          <DialogHeader>
            <DialogTitle>Void bill</DialogTitle>
            <DialogDescription>
              Cancel this whole bill. Nothing has been paid on it. The reason is recorded.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2">
            <label htmlFor="void-bill-reason" className="text-xs font-semibold text-text-muted">
              Reason
            </label>
            <Input
              id="void-bill-reason"
              value={lineReason}
              onChange={(e) => setLineReason(e.target.value)}
              placeholder="e.g. Table left before ordering"
              className="mt-1"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidBillOpen(false)}>
              Keep bill
            </Button>
            <Button variant="danger" onClick={handleVoidBill} disabled={isSubmitting}>
              Void bill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 10. Thermal Printable Receipt Modal */}
      <Dialog open={receiptOpen} onOpenChange={setReceiptOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              <span>Customer Receipt</span>
              {receiptToken ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={copyReceiptLink}
                  className="h-8 gap-1.5 text-xs"
                >
                  {copiedLink ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedLink ? "Copied!" : "Copy Link"}</span>
                </Button>
              ) : null}
            </DialogTitle>
          </DialogHeader>

          {/* Thermal Receipt Visual */}
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-surface-muted/30 p-4 font-mono text-xs">
            <div className="flex flex-col items-center border-b border-dashed border-border pb-3 text-center">
              <p className="text-sm font-bold">KALEVA RESTAURANT</p>
              <p className="text-text-muted">{tableLabel}</p>
              {bill.invoiceNumber ? <p className="mt-1 text-xs">{bill.invoiceNumber}</p> : null}
              <p className="text-text-muted">
                {new Date(bill.createdAt).toLocaleDateString("en-IN")}
              </p>
            </div>

            <div className="flex flex-col gap-2 border-b border-dashed border-border py-3">
              {bill.lines.map((l) => (
                <div key={l.id} className="flex justify-between">
                  <span>
                    {l.quantity}x {l.itemName}
                  </span>
                  <span>
                    <MoneyText paise={l.netPaise} />
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-1 border-b border-dashed border-border py-3">
              <div className="flex justify-between text-text-muted">
                <span>Subtotal:</span>
                <span>
                  <MoneyText paise={bill.subtotalPaise} />
                </span>
              </div>
              {bill.discountPaise > 0 ? (
                <div className="flex justify-between text-success">
                  <span>Discount:</span>
                  <span>
                    -<MoneyText paise={bill.discountPaise} />
                  </span>
                </div>
              ) : null}
              {bill.serviceChargePaise > 0 ? (
                <div className="flex justify-between text-text-muted">
                  <span>Service charge:</span>
                  <span>
                    <MoneyText paise={bill.serviceChargePaise} />
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between text-text-muted">
                <span>Taxes:</span>
                <span>
                  <MoneyText paise={bill.taxTotalPaise} />
                </span>
              </div>
              {bill.roundOffPaise !== 0 ? (
                <div className="flex justify-between text-text-muted">
                  <span>Round off:</span>
                  <span>
                    <MoneyText paise={bill.roundOffPaise} />
                  </span>
                </div>
              ) : null}
              <div className="mt-1 flex justify-between text-sm font-bold">
                <span>TOTAL:</span>
                <span>
                  <MoneyText paise={bill.totalPaise} />
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center pt-3 text-center text-text-muted">
              <p>Thank you for dining with us!</p>
              {bill.invoiceNumber ? <p className="text-[10px]">FSSAI / GST Compliant</p> : null}
            </div>
          </div>

          <DialogFooter className="flex sm:justify-between">
            <Button variant="outline" onClick={() => setReceiptOpen(false)}>
              Close
            </Button>
            <Button onClick={() => window.print()} className="gap-2">
              <Printer className="h-4 w-4" />
              <span>Print 80mm</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
