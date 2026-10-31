/**
 * Reporting definitions and single glossary of metrics (Tech_7.1.1, HLD_7.1.1, UX_7.1.1).
 * Every report, dashboard card, and CSV export in the system must use these exact
 * definitions and formulas.
 */

export type MetricDefinition = {
  key: string;
  label: string;
  shortDescription: string;
  fullDefinition: string;
  formula: string;
};

export const REPORT_GLOSSARY: Record<string, MetricDefinition> = {
  grossSales: {
    key: "grossSales",
    label: "Gross Sales",
    shortDescription: "Total item value before deductions",
    fullDefinition:
      "The sum of all line item prices and modifier charges across billable orders before any discounts, comps, or deductions are applied.",
    formula: "Sum(Item Price × Quantity + Modifiers)",
  },
  discounts: {
    key: "discounts",
    label: "Discounts",
    shortDescription: "Total price reductions & comps",
    fullDefinition:
      "All promotional percentage discounts, fixed-amount discounts, and complimentary item values given to guests.",
    formula: "Bill Discounts + Line Discounts + Complimentary Line Values",
  },
  netSales: {
    key: "netSales",
    label: "Net Sales",
    shortDescription: "Revenue after discounts",
    fullDefinition:
      "What the food and drink on paid bills sold for, before tax, service charge and round-off. When menu prices include tax, the tax inside the price is taken out. Open bills and practice orders are not counted.",
    formula: "Total - Round-Off - Service Charge - Taxes (paid bills)",
  },
  taxes: {
    key: "taxes",
    label: "Taxes",
    shortDescription: "Total GST & statutory taxes",
    fullDefinition:
      "Statutory taxes (CGST, SGST, IGST, VAT) computed on taxable net amounts based on configured tax rates.",
    formula: "Sum(Taxable Net × Tax Rate %)",
  },
  serviceCharge: {
    key: "serviceCharge",
    label: "Service Charge",
    shortDescription: "Outlet service charges",
    fullDefinition:
      "Discretionary restaurant service charge applied to bills as configured in outlet settings.",
    formula: "Net Sales × Service Charge Rate %",
  },
  roundOff: {
    key: "roundOff",
    label: "Round-Off",
    shortDescription: "Rounding adjustment",
    fullDefinition:
      "Fractional rupee adjustment applied to round the grand total to the nearest whole integer rupee.",
    formula: "Round(Calculated Total) - Calculated Total",
  },
  totalBilled: {
    key: "totalBilled",
    label: "Total Billed",
    shortDescription: "Final bill amount to guests",
    fullDefinition:
      "The final payable amount on bills paid in full on the business days in the range. A day runs from the outlet's day cut-off, not from midnight UTC.",
    formula: "Net Sales + Taxes + Service Charge + Round-Off",
  },
  collected: {
    key: "collected",
    label: "Collected",
    shortDescription: "Total payments received",
    fullDefinition:
      "All money taken from guests across all payment methods (Cash, UPI, Card, Other), counted on the business day it was taken.",
    formula: "Sum(Cash + UPI + Card + Other Payments)",
  },
  refunds: {
    key: "refunds",
    label: "Refunds",
    shortDescription: "Total money returned to guests",
    fullDefinition:
      "Total payments returned to guests, counted on the business day the refund was paid out, whichever day the payment was taken.",
    formula: "Sum(Issued Refunds)",
  },
  netCollected: {
    key: "netCollected",
    label: "Net Collected",
    shortDescription: "Collections minus refunds",
    fullDefinition:
      "The net cash and electronic funds retained by the restaurant.",
    formula: "Collected - Refunds",
  },
  outstanding: {
    key: "outstanding",
    label: "Still to Collect",
    shortDescription: "Unpaid balance on bills",
    fullDefinition:
      "The balance due on bills that are open or part paid right now. These bills are not sales until they are paid.",
    formula: "Total Billed - Total Paid (for open bills)",
  },
  writtenOff: {
    key: "writtenOff",
    label: "Written Off",
    shortDescription: "Unpaid amounts given up at table close",
    fullDefinition:
      "The part of a bill that was never paid when staff closed the table, for example when guests left without paying. The bill is settled as a sale and the amount given up is shown here, so Total Billed less Collected less Written Off is what is still to collect.",
    formula: "Sum(Written-off amounts on paid bills)",
  },
  unsettled: {
    key: "unsettled",
    label: "Unsettled",
    shortDescription: "Active orders not yet billed",
    fullDefinition:
      "The estimated value of orders currently confirmed or served on open tables that have not been settled.",
    formula: "Sum(Confirmed & Served Orders on Active Sessions)",
  },
  aov: {
    key: "aov",
    label: "Average Order Value (AOV)",
    shortDescription: "Average spend per bill",
    fullDefinition:
      "The average billed amount per settled or open bill.",
    formula: "Total Billed / Total Bills Count",
  },
};
