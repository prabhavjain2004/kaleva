import { and, desc, eq, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { serverEnv } from "@/lib/env";
import { extractInclusiveTax } from "@/lib/money";
import { emitEvent } from "@/lib/outbox";
import { businessDate } from "@/lib/time";
import { audit } from "@/modules/audit";
import { nextCounterValue } from "@/modules/tenancy";
import { subscriptionInvoices } from "./schema";

/**
 * Kaleva's own invoices for subscription fees (Tech_8.3.4). A paid invoice is issued when the
 * provider reports a successful charge. Numbers are gapless per financial year, taken under a row
 * lock in the same transaction that stores the invoice, so a failed charge never burns a number.
 *
 * Tax: none. Kaleva is not GST-registered, so its own invoices carry no GST and the price is the amount charged (braindump A161).
 * The tax columns stay at zero so a registration later only needs a rate here, after the accountant has seen the layout (H.6).
 */
export const SERVICE_TAX_RATE_BP = 0;

export function serviceFinancialYear(date: string): string {
  const [y, m] = date.split("-").map(Number) as [number, number];
  return m >= 4 ? `${y}-${String((y + 1) % 100).padStart(2, "0")}` : `${y - 1}-${String(y % 100).padStart(2, "0")}`;
}

/** Kaleva's own invoice numbers stay within 16 characters, as rule 46 of the CGST Rules would require once Kaleva registers (issue #16). */
export const SERVICE_INVOICE_NUMBER_MAX_LENGTH = 16;

/** For example `KSI/26-27/00001` (15 characters). */
export function formatServiceInvoiceNumber(financialYear: string, sequence: number): string {
  const [from = "", to = ""] = financialYear.split("-");
  return `KSI/${from.slice(-2)}-${to}/${String(sequence).padStart(5, "0")}`;
}

async function nextServiceInvoiceNumber(tx: Tx, financialYear: string): Promise<string> {
  // Kaleva's own numbers belong to no restaurant, so the counter has no organisation.
  const sequence = await nextCounterValue(tx, { kind: "service_invoice", period: financialYear });
  return formatServiceInvoiceNumber(financialYear, sequence);
}

export type IssuedServiceInvoice = {
  id: string;
  invoiceNumber: string;
  /** False when this charge already had an invoice (a repeated webhook). */
  created: boolean;
};

export async function issueServiceInvoice(
  tx: Tx,
  input: {
    organizationId: string;
    subscriptionId: string | null;
    description: string;
    totalPaise: number;
    periodStart: Date;
    periodEnd: Date;
    providerPaymentId: string;
  },
): Promise<IssuedServiceInvoice> {
  const [existing] = await tx
    .select({ id: subscriptionInvoices.id, invoiceNumber: subscriptionInvoices.invoiceNumber })
    .from(subscriptionInvoices)
    .where(
      and(
        eq(subscriptionInvoices.organizationId, input.organizationId),
        eq(subscriptionInvoices.providerPaymentId, input.providerPaymentId),
      ),
    )
    .limit(1);
  if (existing) return { ...existing, created: false };

  const now = new Date();
  const issueDate = businessDate(now, "Asia/Kolkata", "00:00");
  const invoiceNumber = await nextServiceInvoiceNumber(tx, serviceFinancialYear(issueDate));
  const rateBp = SERVICE_TAX_RATE_BP;
  const { tax, net } = extractInclusiveTax(input.totalPaise, rateBp);

  const [row] = await tx
    .insert(subscriptionInvoices)
    .values({
      organizationId: input.organizationId,
      subscriptionId: input.subscriptionId,
      invoiceNumber,
      amountPaise: input.totalPaise,
      subtotalPaise: net,
      taxPaise: tax,
      taxRateBp: rateBp,
      description: input.description,
      status: "paid",
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      paidAt: now,
      providerPaymentId: input.providerPaymentId,
    })
    .returning({ id: subscriptionInvoices.id });
  if (!row) throw new Error("Invoice insert returned no row");

  await audit(tx, {
    organizationId: input.organizationId,
    actor: { type: "system" },
    action: "subscription.invoice_issued",
    entity: { type: "subscription_invoice", id: row.id },
    after: { invoiceNumber, totalPaise: input.totalPaise },
  });
  await emitEvent(tx, {
    organizationId: input.organizationId,
    type: "subscription.invoice_issued",
    aggregateType: "subscription_invoice",
    aggregateId: row.id,
    payload: {
      invoiceNumber,
      totalPaise: input.totalPaise,
      periodLabel: `${issueDate.slice(0, 7)}`,
    },
    dedupeKey: `invoice:${input.organizationId}:${input.providerPaymentId}`,
  });
  return { id: row.id, invoiceNumber, created: true };
}

export type ServiceInvoiceView = {
  id: string;
  invoiceNumber: string;
  description: string;
  status: string;
  totalPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  taxRateBp: number;
  periodStart: Date;
  periodEnd: Date;
  paidAt: Date | null;
  seller: { name: string; gstin: string | null };
};

export function sellerDetails(): { name: string; gstin: string | null } {
  const env = serverEnv();
  return { name: env.SERVICE_INVOICE_SELLER_NAME ?? "Kaleva", gstin: env.SERVICE_INVOICE_SELLER_GSTIN ?? null };
}

export async function listServiceInvoices(tx: Tx, limit = 24): Promise<ServiceInvoiceView[]> {
  const rows = await tx
    .select()
    .from(subscriptionInvoices)
    .orderBy(desc(subscriptionInvoices.createdAt))
    .limit(Math.min(limit, 100));
  const seller = sellerDetails();
  return rows.map((r) => ({
    id: r.id,
    invoiceNumber: r.invoiceNumber,
    description: r.description,
    status: r.status,
    totalPaise: r.amountPaise,
    subtotalPaise: r.subtotalPaise,
    taxPaise: r.taxPaise,
    taxRateBp: r.taxRateBp,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    paidAt: r.paidAt,
    seller,
  }));
}

export async function getServiceInvoice(tx: Tx, invoiceId: string): Promise<ServiceInvoiceView | null> {
  const [r] = await tx
    .select()
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.id, invoiceId))
    .limit(1);
  if (!r) return null;
  return {
    id: r.id,
    invoiceNumber: r.invoiceNumber,
    description: r.description,
    status: r.status,
    totalPaise: r.amountPaise,
    subtotalPaise: r.subtotalPaise,
    taxPaise: r.taxPaise,
    taxRateBp: r.taxRateBp,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    paidAt: r.paidAt,
    seller: sellerDetails(),
  };
}

/** Counts the invoices a restaurant has. Used by tests. */
export async function countServiceInvoices(tx: Tx, organizationId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(subscriptionInvoices)
    .where(eq(subscriptionInvoices.organizationId, organizationId));
  return row?.n ?? 0;
}
