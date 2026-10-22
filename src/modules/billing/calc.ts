import {
  allocate,
  extractInclusiveTax,
  mulBps,
  mulQty,
  roundOffToRupee,
  type Bps,
  type Paise,
} from "@/lib/money";
import type { TaxBreakupItem } from "./schema";

export type BillingLineInput = {
  id: string;
  itemName: string;
  variantName: string;
  quantity: number;
  unitPricePaise: Paise;
  modifiersPricePaise: Paise;
  taxRateName: string;
  taxRateBp: Bps;
  status?: "active" | "comped" | "voided";
  lineDiscountPaise?: Paise;
};

export type BillDiscountInput = {
  type: "percent" | "amount";
  percentBp?: Bps;
  amountPaise?: Paise;
} | null;

export type ServiceChargeConfig = {
  enabled: boolean;
  rateBp: Bps;
  taxable: boolean;
};

export type CalculatedLine = {
  id: string;
  itemName: string;
  variantName: string;
  quantity: number;
  unitPricePaise: Paise;
  modifiersPricePaise: Paise;
  grossPaise: Paise;
  discountPaise: Paise;
  netPaise: Paise;
  taxRateName: string;
  taxRateBp: Bps;
  taxPaise: Paise;
  status: "active" | "comped" | "voided";
};

export type BillCalculationResult = {
  lines: CalculatedLine[];
  subtotalPaise: Paise;
  discountPaise: Paise;
  discountedSubtotalPaise: Paise;
  serviceChargePaise: Paise;
  taxTotalPaise: Paise;
  taxBreakup: TaxBreakupItem[];
  roundOffPaise: Paise;
  totalPaise: Paise;
  duePaise: Paise;
};

/**
 * Exact Money and Tax calculation engine for bills (Tech_6.1.1, Tech_6.1.2, Tech_6.1.3).
 *
 * Calculation order:
 * 1. Line gross amount = (variant price + modifiers) × quantity.
 * 2. Line discounts and comps applied (comped lines have 100% discount, voided lines contribute 0).
 * 3. A bill-level discount is spread across eligible lines in proportion to their remaining amount
 *    using the largest-remainder method (allocate) so pieces add up exactly.
 * 4. Service charge is computed on the discounted subtotal.
 * 5. Tax is computed per line:
 *    - Tax-exclusive: on line net amount (+ share of taxable service charge).
 *    - Tax-inclusive: extracted from line net amount (Tech_6.1.3).
 * 6. A round-off line brings the total to the nearest rupee, shown separately.
 */
export function calculateBill(params: {
  lines: BillingLineInput[];
  billDiscount?: BillDiscountInput;
  pricingMode?: "tax_exclusive" | "tax_inclusive";
  serviceCharge?: ServiceChargeConfig;
  paidPaise?: Paise;
  refundedPaise?: Paise;
}): BillCalculationResult {
  const {
    lines: inputLines,
    billDiscount = null,
    pricingMode = "tax_exclusive",
    serviceCharge = { enabled: false, rateBp: 0, taxable: false },
    paidPaise = 0,
    refundedPaise = 0,
  } = params;

  // 1. Calculate line gross amounts
  const preliminaryLines: {
    input: BillingLineInput;
    status: "active" | "comped" | "voided";
    grossPaise: Paise;
    initialDiscountPaise: Paise;
    eligibleForBillDiscount: boolean;
  }[] = inputLines.map((line) => {
    const status = line.status ?? "active";
    if (status === "voided") {
      return {
        input: line,
        status: "voided",
        grossPaise: 0,
        initialDiscountPaise: 0,
        eligibleForBillDiscount: false,
      };
    }

    const singleUnitPrice = line.unitPricePaise + line.modifiersPricePaise;
    const grossPaise = mulQty(singleUnitPrice, line.quantity);

    if (status === "comped") {
      // 100% complimentary
      return {
        input: line,
        status: "comped",
        grossPaise,
        initialDiscountPaise: grossPaise,
        eligibleForBillDiscount: false,
      };
    }

    const lineDiscount = Math.min(grossPaise, Math.max(0, line.lineDiscountPaise ?? 0));
    return {
      input: line,
      status: "active",
      grossPaise,
      initialDiscountPaise: lineDiscount,
      eligibleForBillDiscount: grossPaise > lineDiscount,
    };
  });

  const subtotalPaise = preliminaryLines.reduce((sum, l) => sum + l.grossPaise, 0);

  // Remaining gross after line discounts for active lines
  const eligibleRemaining = preliminaryLines.map((l) =>
    l.eligibleForBillDiscount ? l.grossPaise - l.initialDiscountPaise : 0,
  );
  const eligibleSum = eligibleRemaining.reduce((a, b) => a + b, 0);

  // 2. Bill-level discount computation and largest-remainder allocation
  let billDiscountPaise: Paise = 0;
  if (billDiscount && eligibleSum > 0) {
    if (billDiscount.type === "percent") {
      const rateBp = billDiscount.percentBp ?? 0;
      billDiscountPaise = mulBps(eligibleSum, rateBp);
    } else {
      billDiscountPaise = Math.min(eligibleSum, Math.max(0, billDiscount.amountPaise ?? 0));
    }
  }

  const allocatedBillDiscounts = allocate(billDiscountPaise, eligibleRemaining);

  // 3. Finalize lines net amounts
  const linesWithNet = preliminaryLines.map((l, index) => {
    const totalLineDiscount = l.initialDiscountPaise + (allocatedBillDiscounts[index] ?? 0);
    const netPaise = Math.max(0, l.grossPaise - totalLineDiscount);
    return {
      ...l,
      discountPaise: totalLineDiscount,
      netPaise,
    };
  });

  const totalDiscountPaise = linesWithNet.reduce((sum, l) => sum + l.discountPaise, 0);
  const discountedSubtotalPaise = linesWithNet.reduce((sum, l) => sum + l.netPaise, 0);

  // 4. Service charge
  let serviceChargePaise: Paise = 0;
  if (serviceCharge.enabled && serviceCharge.rateBp > 0 && discountedSubtotalPaise > 0) {
    serviceChargePaise = mulBps(discountedSubtotalPaise, serviceCharge.rateBp);
  }

  // 5. Taxes
  // Tax map: key -> { rateName, rateBp, taxablePaise, taxPaise }
  const taxMap = new Map<string, TaxBreakupItem>();

  let calculatedLines: CalculatedLine[] = [];

  if (pricingMode === "tax_inclusive") {
    // Tax is extracted from net line amounts
    calculatedLines = linesWithNet.map((l) => {
      let taxPaise: Paise = 0;
      if (l.netPaise > 0 && l.input.taxRateBp > 0) {
        const extracted = extractInclusiveTax(l.netPaise, l.input.taxRateBp);
        taxPaise = extracted.tax;

        const key = `${l.input.taxRateName}_${l.input.taxRateBp}`;
        const existing = taxMap.get(key) ?? {
          rateName: l.input.taxRateName,
          rateBp: l.input.taxRateBp,
          taxablePaise: 0,
          taxPaise: 0,
        };
        existing.taxablePaise += extracted.net;
        existing.taxPaise += taxPaise;
        taxMap.set(key, existing);
      }

      return {
        id: l.input.id,
        itemName: l.input.itemName,
        variantName: l.input.variantName,
        quantity: l.input.quantity,
        unitPricePaise: l.input.unitPricePaise,
        modifiersPricePaise: l.input.modifiersPricePaise,
        grossPaise: l.grossPaise,
        discountPaise: l.discountPaise,
        netPaise: l.netPaise,
        taxRateName: l.input.taxRateName,
        taxRateBp: l.input.taxRateBp,
        taxPaise,
        status: l.status,
      };
    });
  } else {
    // Tax-exclusive
    // If service charge is taxable, allocate service charge across active lines by netPaise
    const activeNetAmounts = linesWithNet.map((l) => l.netPaise);
    const serviceChargeShares =
      serviceCharge.taxable && serviceChargePaise > 0
        ? allocate(serviceChargePaise, activeNetAmounts)
        : activeNetAmounts.map(() => 0);

    calculatedLines = linesWithNet.map((l, index) => {
      let taxPaise: Paise = 0;
      if (l.netPaise > 0 && l.input.taxRateBp > 0) {
        const taxableBase = l.netPaise + (serviceChargeShares[index] ?? 0);
        taxPaise = mulBps(taxableBase, l.input.taxRateBp);

        const key = `${l.input.taxRateName}_${l.input.taxRateBp}`;
        const existing = taxMap.get(key) ?? {
          rateName: l.input.taxRateName,
          rateBp: l.input.taxRateBp,
          taxablePaise: 0,
          taxPaise: 0,
        };
        existing.taxablePaise += taxableBase;
        existing.taxPaise += taxPaise;
        taxMap.set(key, existing);
      }

      return {
        id: l.input.id,
        itemName: l.input.itemName,
        variantName: l.input.variantName,
        quantity: l.input.quantity,
        unitPricePaise: l.input.unitPricePaise,
        modifiersPricePaise: l.input.modifiersPricePaise,
        grossPaise: l.grossPaise,
        discountPaise: l.discountPaise,
        netPaise: l.netPaise,
        taxRateName: l.input.taxRateName,
        taxRateBp: l.input.taxRateBp,
        taxPaise,
        status: l.status,
      };
    });
  }

  const taxTotalPaise = Array.from(taxMap.values()).reduce((sum, item) => sum + item.taxPaise, 0);

  // 6. Round-off and Total
  let totalBeforeRoundOff: Paise = 0;
  if (pricingMode === "tax_inclusive") {
    totalBeforeRoundOff = discountedSubtotalPaise + serviceChargePaise;
  } else {
    totalBeforeRoundOff = discountedSubtotalPaise + serviceChargePaise + taxTotalPaise;
  }

  const roundOffPaise = roundOffToRupee(totalBeforeRoundOff);
  const totalPaise = totalBeforeRoundOff + roundOffPaise;
  const duePaise = Math.max(0, totalPaise - paidPaise + refundedPaise);

  return {
    lines: calculatedLines,
    subtotalPaise,
    discountPaise: totalDiscountPaise,
    discountedSubtotalPaise,
    serviceChargePaise,
    taxTotalPaise,
    taxBreakup: Array.from(taxMap.values()),
    roundOffPaise,
    totalPaise,
    duePaise,
  };
}
