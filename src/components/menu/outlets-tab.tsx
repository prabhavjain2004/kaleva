"use client";

import * as React from "react";
import { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { formatInr } from "@/lib/money";
import {
  outletHiddenAction,
  outletPriceAction,
  resetOutletAction,
  soldOutAction,
} from "@/app/(staff)/app/(shell)/menu/actions";
import { MoneyInput } from "./money-input";
import { useMenuRun } from "./use-menu-run";

export type OutletRow = {
  branchId: string;
  branchName: string;
  overrideHidden: boolean | null;
  overrideAvailable: boolean | null;
  variants: {
    variantId: string;
    name: string;
    pricePaise: number;
    overridePricePaise: number | null;
    overrideAvailable: boolean | null;
  }[];
  /** What this person may change here. */
  canManage: boolean;
  canAvailability: boolean;
};

/**
 * The "Outlets" tab of a dish (UX_3.2.2). One block per outlet with price, availability and visibility. Anything that
 * differs from the restaurant default is marked "Different here" with a way back to the default.
 */
export function OutletsTab({
  itemId,
  itemAvailable,
  rows,
}: {
  itemId: string;
  itemAvailable: boolean;
  rows: OutletRow[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-text-muted">
        Each outlet uses the restaurant price and settings unless you change them here.
      </p>
      <ul className="flex flex-col gap-4">
        {rows.map((row) => (
          <OutletBlock key={row.branchId} row={row} itemId={itemId} itemAvailable={itemAvailable} />
        ))}
      </ul>
    </div>
  );
}

function Different({ onReset, disabled }: { onReset: () => void; disabled: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Badge tone="primary">Different here</Badge>
      {disabled ? null : (
        <Button variant="link" size="sm" className="h-auto" onClick={onReset}>
          Reset to default
        </Button>
      )}
    </span>
  );
}

function OutletBlock({
  row,
  itemId,
  itemAvailable,
}: {
  row: OutletRow;
  itemId: string;
  itemAvailable: boolean;
}) {
  const { run } = useMenuRun();
  const id = useId();
  const [prices, setPrices] = useState<Record<string, number | null>>(
    Object.fromEntries(row.variants.map((v) => [v.variantId, v.overridePricePaise])),
  );
  const available = row.overrideAvailable ?? itemAvailable;
  const visible = row.overrideHidden !== true;
  const differentAvailable =
    row.overrideAvailable !== null && row.overrideAvailable !== itemAvailable;

  return (
    <li className="flex flex-col gap-4 rounded-(--card-radius) border border-border bg-surface p-4">
      <h3 className="text-lg font-semibold">{row.branchName}</h3>
      <div className="flex flex-col gap-3">
        {row.variants.map((v) => (
          <div key={v.variantId} className="flex flex-wrap items-end gap-3">
            <MoneyInput
              className="w-40"
              label={row.variants.length > 1 ? `${v.name} price` : "Price"}
              valuePaise={prices[v.variantId] ?? null}
              placeholder={formatInr(v.pricePaise, { symbol: false, trimZeroDecimals: true })}
              hint={`Restaurant price ${formatInr(v.pricePaise, { trimZeroDecimals: true })}`}
              disabled={!row.canManage}
              onChange={(paise) => setPrices((p) => ({ ...p, [v.variantId]: paise }))}
            />
            {row.canManage ? (
              <Button
                variant="outline"
                size="sm"
                disabled={(prices[v.variantId] ?? null) === v.overridePricePaise}
                onClick={() =>
                  void run(outletPriceAction, {
                    branchId: row.branchId,
                    variantId: v.variantId,
                    pricePaise: prices[v.variantId] ?? "",
                  })
                }
              >
                Save price
              </Button>
            ) : null}
            {v.overridePricePaise !== null ? (
              <Different
                disabled={!row.canManage}
                onReset={() => {
                  setPrices((p) => ({ ...p, [v.variantId]: null }));
                  void run(resetOutletAction, {
                    branchId: row.branchId,
                    itemId,
                    variantId: v.variantId,
                    what: "price",
                  });
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-avail`}
            checked={available}
            disabled={!row.canAvailability}
            onCheckedChange={(on) =>
              void run(soldOutAction, {
                branchId: row.branchId,
                kind: "item",
                id: itemId,
                soldOut: !on,
              })
            }
          />
          <div className="flex flex-col gap-1 pt-2.5">
            <Label htmlFor={`${id}-avail`}>Available here</Label>
            <p className="text-sm text-text-muted">
              {available ? "Guests can order it." : "Shown as sold out."}
            </p>
            {differentAvailable ? (
              <Badge tone="primary" className="w-fit">
                Different here
              </Badge>
            ) : null}
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-visible`}
            checked={visible}
            disabled={!row.canManage}
            onCheckedChange={(on) =>
              void run(outletHiddenAction, {
                branchId: row.branchId,
                itemId,
                hidden: on ? "" : "true",
              })
            }
          />
          <div className="flex flex-col gap-1 pt-2.5">
            <Label htmlFor={`${id}-visible`}>Shown at this outlet</Label>
            <p className="text-sm text-text-muted">
              {visible ? "Guests see it on the menu." : "Hidden from guests here."}
            </p>
            {row.overrideHidden === true ? (
              <Different
                disabled={!row.canManage}
                onReset={() =>
                  void run(resetOutletAction, { branchId: row.branchId, itemId, what: "hidden" })
                }
              />
            ) : null}
          </div>
        </div>
      </div>
    </li>
  );
}
