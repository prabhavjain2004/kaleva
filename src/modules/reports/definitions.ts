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
      "Gross sales minus total discounts. Represents actual food and beverage revenue before taxes and service charges.",
    formula: "Gross Sales - Discounts",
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
      "The final payable amount charged to guests across all issued bills.",
    formula: "Net Sales + Taxes + Service Charge + Round-Off",
  },
  collected: {
    key: "collected",
    label: "Collected",
    shortDescription: "Total payments received",
    fullDefinition:
      "All money collected from guests across all payment methods (Cash, UPI, Card, Other).",
    formula: "Sum(Cash + UPI + Card + Other Payments)",
  },
  refunds: {
    key: "refunds",
    label: "Refunds",
    shortDescription: "Total money returned to guests",
    fullDefinition:
      "Total payments returned to guests against settled bills with audit reasons.",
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
      "The remaining balance due on open or partially paid bills for dining sessions.",
    formula: "Total Billed - Total Paid (for open bills)",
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
