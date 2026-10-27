import { formatInr } from "@/lib/money";
import { charsPerLine, twoColumns } from "./escpos";
import type { PrintDocument, PrintLine } from "./schema";

/**
 * What a kitchen ticket and a receipt look like on paper (UX_9.5.1). Pure functions: the data comes
 * in, a laid-out document comes out. Layout is decided here once, so a browser print and a thermal
 * printer show the same thing.
 */
export type TicketPrintData = {
  orderNumber: number;
  tableLabel: string;
  stationName: string;
  at: string;
  items: { quantity: number; name: string; variant: string; modifiers: string[]; note: string | null }[];
};

export function ticketDocument(data: TicketPrintData): PrintDocument {
  const lines: PrintLine[] = [
    { text: `#${String(data.orderNumber).padStart(3, "0")}`, align: "center", bold: true, large: true },
    { text: data.tableLabel, align: "center", bold: true, large: true },
    { text: `${data.stationName}  ${data.at}`, align: "center" },
    { text: "--------------------------------" },
  ];
  for (const item of data.items) {
    lines.push({
      text: `${item.quantity} x ${item.name}${item.variant && item.variant !== "Standard" ? ` (${item.variant})` : ""}`,
      bold: true,
    });
    for (const m of item.modifiers) lines.push({ text: `   + ${m}` });
    if (item.note) lines.push({ text: `   Note: ${item.note}` });
  }
  return { title: `Ticket #${data.orderNumber}`, lines };
}

export type ReceiptPrintData = {
  restaurantName: string;
  /** The registered business name, printed under the restaurant name when it is different. */
  legalName?: string | null;
  branchName: string;
  branchAddress: string | null;
  gstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  tableLabel: string;
  billDate: string;
  lines: { quantity: number; name: string; netPaise: number }[];
  subtotalPaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  taxTotalPaise: number;
  /** The tax as it is printed, for example CGST and SGST lines. When empty, one "Tax" line is printed. */
  taxLines?: { label: string; taxPaise: number }[];
  roundOffPaise: number;
  totalPaise: number;
  payments: { method: string; amountPaise: number }[];
};

const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  upi_manual: "UPI",
  card_manual: "Card",
  online: "Online",
  other: "Other",
};

export function receiptDocument(data: ReceiptPrintData, paperWidthMm: number): PrintDocument {
  const width = charsPerLine(paperWidthMm);
  const rule: PrintLine = { text: "-".repeat(width) };
  const lines: PrintLine[] = [
    { text: data.restaurantName, align: "center", bold: true, large: true },
  ];
  if (data.legalName && data.legalName.toLowerCase() !== data.restaurantName.toLowerCase()) {
    lines.push({ text: data.legalName, align: "center" });
  }
  lines.push({ text: data.branchName, align: "center" });
  if (data.branchAddress) lines.push({ text: data.branchAddress, align: "center" });
  if (data.gstin) lines.push({ text: `GSTIN ${data.gstin}`, align: "center" });
  lines.push(rule);
  if (data.invoiceNumber) lines.push({ text: `Invoice ${data.invoiceNumber}` });
  lines.push({ text: `${data.tableLabel}   ${data.invoiceDate ?? data.billDate}` });
  lines.push(rule);
  for (const l of data.lines) {
    lines.push({ text: twoColumns(`${l.quantity} x ${l.name}`, formatInr(l.netPaise), width) });
  }
  lines.push(rule);
  lines.push({ text: twoColumns("Subtotal", formatInr(data.subtotalPaise), width) });
  if (data.discountPaise > 0) lines.push({ text: twoColumns("Discount", `-${formatInr(data.discountPaise)}`, width) });
  if (data.serviceChargePaise > 0) lines.push({ text: twoColumns("Service charge", formatInr(data.serviceChargePaise), width) });
  if (data.taxLines && data.taxLines.length > 0) {
    for (const t of data.taxLines) lines.push({ text: twoColumns(t.label, formatInr(t.taxPaise), width) });
  } else if (data.taxTotalPaise > 0) {
    lines.push({ text: twoColumns("Tax", formatInr(data.taxTotalPaise), width) });
  }
  if (data.roundOffPaise !== 0) lines.push({ text: twoColumns("Round off", formatInr(data.roundOffPaise), width) });
  lines.push({ text: twoColumns("TOTAL", formatInr(data.totalPaise), width), bold: true });
  for (const p of data.payments) {
    lines.push({ text: twoColumns(METHOD_LABEL[p.method] ?? p.method, formatInr(p.amountPaise), width) });
  }
  lines.push(rule);
  lines.push({ text: "Thank you. Please visit again.", align: "center" });
  return { title: `Receipt ${data.invoiceNumber ?? ""}`.trim(), lines };
}
