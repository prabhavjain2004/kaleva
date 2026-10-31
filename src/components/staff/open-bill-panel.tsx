"use client";

import * as React from "react";
import { Receipt } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MoneyText } from "@/components/shared/money-text";
import { IDLE } from "@/lib/http/action";
import type { SessionBillPreview } from "@/modules/billing/client";
import { openBillAction } from "@/app/(staff)/app/(shell)/billing/actions";

/**
 * What the cashier sees for a table before its bill is opened, and the notice shown when the stored bill has fallen behind the
 * orders. Looking at a table writes nothing: the bill is made, or brought up to date, only when the cashier presses the button
 * (issue #12).
 */
export function OpenBillPanel({
  sessionId,
  tableLabel,
  preview,
  stale,
}: {
  sessionId: string;
  tableLabel: string;
  /** Set when no bill is open yet. */
  preview?: SessionBillPreview | null;
  /** Set when a bill is open but the orders have changed since. */
  stale?: boolean;
}) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("sessionId", sessionId);
      const res = await openBillAction(IDLE, fd);
      if (res.status === "error") setError(res.message);
    } finally {
      setBusy(false);
    }
  };

  if (stale) {
    return (
      <Alert tone="warning" title="Orders have changed since this bill was worked out">
        <div className="flex flex-wrap items-center gap-3">
          <p>The totals below may be out of date. Update the bill to include the latest orders.</p>
          <Button size="sm" variant="outline" onClick={open} disabled={busy}>
            Update bill
          </Button>
          {error ? <span className="text-danger">{error}</span> : null}
        </div>
      </Alert>
    );
  }

  if (!preview) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-3">
        <CardTitle className="flex items-center gap-2 text-base font-semibold">
          <Receipt className="h-4 w-4" />
          {tableLabel}: no bill opened yet
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {preview.itemCount === 0 ? (
          <p className="text-sm text-text-muted">
            There are no confirmed orders on this table yet.
          </p>
        ) : (
          <dl className="grid grid-cols-2 gap-y-1 text-sm sm:max-w-sm">
            <dt className="text-text-muted">Items</dt>
            <dd className="text-right font-mono">{preview.itemCount}</dd>
            <dt className="text-text-muted">Subtotal</dt>
            <dd className="text-right font-mono">
              <MoneyText paise={preview.subtotalPaise} />
            </dd>
            {preview.discountPaise > 0 ? (
              <>
                <dt className="text-text-muted">Discount</dt>
                <dd className="text-right font-mono">
                  <MoneyText paise={preview.discountPaise} />
                </dd>
              </>
            ) : null}
            {preview.serviceChargePaise > 0 ? (
              <>
                <dt className="text-text-muted">Service charge</dt>
                <dd className="text-right font-mono">
                  <MoneyText paise={preview.serviceChargePaise} />
                </dd>
              </>
            ) : null}
            <dt className="text-text-muted">Tax</dt>
            <dd className="text-right font-mono">
              <MoneyText paise={preview.taxTotalPaise} />
            </dd>
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-mono font-semibold">
              <MoneyText paise={preview.totalPaise} />
            </dd>
          </dl>
        )}
        <p className="text-xs text-text-muted">
          This is a preview worked out from the orders. Opening the bill keeps it and lets you take
          payment.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={open} disabled={busy || !preview.canOpen}>
            Open bill
          </Button>
          {!preview.canOpen ? (
            <span className="text-sm text-text-muted">
              This table is closed, so a bill cannot be opened.
            </span>
          ) : null}
          {error ? <span className="text-sm text-danger">{error}</span> : null}
        </div>
      </CardContent>
    </Card>
  );
}
