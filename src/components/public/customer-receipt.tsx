"use client";

import * as React from "react";
import { Printer, CheckCircle2, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/public/locale-context";
import { PublicHero } from "@/components/shared/public-hero";
import { taxDisplayLines, type ReceiptViewData } from "@/modules/billing/client";

function formatRupees(paise: number): string {
  const rs = Math.abs(paise) / 100;
  const formatted = rs.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return paise < 0 ? `-₹${formatted}` : `₹${formatted}`;
}

export function CustomerReceiptView({
  receipt,
  feedback,
}: {
  receipt: ReceiptViewData;
  /** A rating form, shown once the bill is paid. */
  feedback?: React.ReactNode;
}) {
  const t = useT();
  const isPaid = receipt.duePaise === 0;

  return (
    <div className="min-h-dvh bg-bg px-4 pb-8 flex flex-col items-center justify-start print:bg-white print:p-0">
      {/* Accent header - hidden when printing */}
      <PublicHero overlap className="-mx-4 w-[calc(100%+2rem)] print:hidden">
        <div className="mx-auto flex w-full max-w-md items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="size-5" aria-hidden="true" />
            <span className="font-medium text-sm">{t("receipt.title")}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            shape="pill"
            onClick={() => window.print()}
            className="gap-2"
          >
            <Printer className="size-4" />
            {t("receipt.print")}
          </Button>
        </div>
      </PublicHero>

      {/* 80mm styled receipt card */}
      <div className="relative z-10 -mt-8 w-full max-w-md bg-surface border border-border shadow-float rounded-2xl p-6 print:mt-0 print:border-none print:shadow-none print:p-2 print:max-w-[80mm] print:mx-auto font-mono text-sm text-text">
        {/* Restaurant Header */}
        <div className="text-center pb-4 border-b border-dashed border-border-strong space-y-1">
          <h1 className="text-xl font-bold tracking-tight uppercase font-sans text-text">
            {receipt.restaurantName}
          </h1>
          {receipt.legalName && receipt.legalName.toLowerCase() !== receipt.restaurantName.toLowerCase() && (
            <p className="text-xs font-medium text-text">{receipt.legalName}</p>
          )}
          <p className="text-xs text-text-muted">{receipt.branchName}</p>
          {receipt.branchAddress && (
            <p className="text-xs text-text-muted">{receipt.branchAddress}</p>
          )}
          {receipt.gstin && (
            <p className="text-xs text-text-muted font-mono">{t("receipt.gstin", { gstin: receipt.gstin })}</p>
          )}

          {isPaid && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 mt-2 rounded-full bg-success/10 text-success text-xs font-semibold uppercase tracking-wider print:border print:border-current">
              <CheckCircle2 className="size-3.5" />
              {t("receipt.paid")}
            </div>
          )}
        </div>

        {/* Invoice / Bill Meta */}
        <div className="py-3 border-b border-dashed border-border-strong text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-text-muted">{t("receipt.invoiceNo")}</span>
            <span className="font-semibold">
              {receipt.invoiceNumber ?? t("receipt.billNo", { number: receipt.billNumber })}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-text-muted">{t("receipt.date")}</span>
            <span>{receipt.invoiceDate ?? receipt.billDate}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-text-muted">{t("receipt.table")}</span>
            <span className="font-semibold">{receipt.tableLabel}</span>
          </div>
        </div>

        {/* Line Items */}
        <div className="py-3 border-b border-dashed border-border-strong">
          <div className="flex justify-between text-xs font-semibold text-text-muted pb-2 border-b border-border">
            <span>{t("receipt.item")}</span>
            <span>{t("receipt.qtyRate")}</span>
            <span>{t("receipt.amount")}</span>
          </div>

          <div className="divide-y divide-border/40 text-xs">
            {receipt.lines.map((line, idx) => (
              <div key={idx} className="py-2 space-y-0.5">
                <div className="flex justify-between font-medium">
                  <span className="pr-2">{line.itemName}</span>
                  <span className="whitespace-nowrap font-semibold">
                    {formatRupees(line.grossPaise)}
                  </span>
                </div>
                <div className="flex justify-between text-text-muted text-[11px]">
                  <span>
                    {line.variantName}
                    {line.modifiers.length > 0 &&
                      ` (+${line.modifiers.map((m) => m.name).join(", ")})`}
                  </span>
                  <span>
                    {line.quantity} × {formatRupees(line.unitPricePaise)}
                  </span>
                </div>
                {line.discountPaise > 0 && (
                  <div className="flex justify-between text-success text-[11px]">
                    <span>{t("receipt.discount")}</span>
                    <span>-{formatRupees(line.discountPaise)}</span>
                  </div>
                )}
                {line.status === "comped" && (
                  <span className="text-[10px] font-bold text-success uppercase">[{t("receipt.comped")}]</span>
                )}
                {line.status === "voided" && (
                  <span className="text-[10px] font-bold text-danger uppercase">[{t("receipt.voided")}]</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Totals */}
        <div className="py-3 border-b border-dashed border-border-strong space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-text-muted">{t("receipt.subtotal")}</span>
            <span>{formatRupees(receipt.subtotalPaise)}</span>
          </div>

          {receipt.discountPaise > 0 && (
            <div className="flex justify-between text-success font-medium">
              <span>{t("receipt.discounts")}</span>
              <span>-{formatRupees(receipt.discountPaise)}</span>
            </div>
          )}

          {receipt.serviceChargePaise > 0 && (
            <div className="flex justify-between">
              <span className="text-text-muted">{t("receipt.serviceCharge")}</span>
              <span>{formatRupees(receipt.serviceChargePaise)}</span>
            </div>
          )}

          {taxDisplayLines(receipt.taxBreakup).map((tax, idx) => (
            <div key={idx} className="flex justify-between text-text-muted">
              <span>{tax.label}:</span>
              <span>{formatRupees(tax.taxPaise)}</span>
            </div>
          ))}

          {receipt.roundOffPaise !== 0 && (
            <div className="flex justify-between text-text-muted">
              <span>{t("receipt.roundOff")}</span>
              <span>{formatRupees(receipt.roundOffPaise)}</span>
            </div>
          )}

          <div className="flex justify-between text-base font-bold pt-2 border-t border-border font-sans">
            <span>{t("receipt.total")}</span>
            <span>{formatRupees(receipt.totalPaise)}</span>
          </div>

          <div className="flex justify-between text-xs pt-1 text-text-muted">
            <span>{t("receipt.paidLabel")}</span>
            <span className="font-semibold text-text">{formatRupees(receipt.paidPaise)}</span>
          </div>

          {receipt.duePaise > 0 && (
            <div className="flex justify-between text-xs text-danger font-bold">
              <span>{t("receipt.balanceDue")}</span>
              <span>{formatRupees(receipt.duePaise)}</span>
            </div>
          )}
        </div>

        {/* Payments Summary */}
        {receipt.payments.length > 0 && (
          <div className="py-3 border-b border-dashed border-border-strong text-xs space-y-1">
            <p className="font-semibold text-text-muted uppercase text-[11px]">{t("receipt.paymentDetails")}</p>
            {receipt.payments.map((p, idx) => (
              <div key={idx} className="space-y-0.5">
                <div className="flex justify-between">
                  <span className="capitalize font-medium">{p.method.replace("_", " ")}:</span>
                  <span>{formatRupees(p.amountPaise)}</span>
                </div>
                {p.tenderedPaise != null && p.changePaise != null && (
                  <div className="flex justify-between text-text-muted text-[11px]">
                    <span>{t("receipt.tendered", { amount: formatRupees(p.tenderedPaise) })}</span>
                    <span>{t("receipt.change", { amount: formatRupees(p.changePaise) })}</span>
                  </div>
                )}
                {p.reference && (
                  <div className="text-[10px] text-text-muted">{t("receipt.ref", { ref: p.reference })}</div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Footer */}
        <div className="pt-4 text-center text-[11px] text-text-muted space-y-1 font-sans">
          <p className="font-medium">{t("receipt.thanks")}</p>
          <p className="text-[10px] text-text-muted/80">
            {t("receipt.expires", { date: receipt.expiresAt })}
          </p>
        </div>
        {isPaid ? feedback : null}
      </div>
    </div>
  );
}
