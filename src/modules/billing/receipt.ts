import { and, eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { isUuid } from "@/lib/id";
import { serverEnv } from "@/lib/env";
import { signValue, verifyValue } from "@/lib/signed";
import { AppError } from "@/lib/errors";
import { organizations, branches } from "@/modules/tenancy/schema";
import { tables } from "@/modules/tables/schema";
import { tableSessions } from "@/modules/orders/schema";
import { bills, billLines, payments, type ModifierSnapshot, type TaxBreakupItem } from "./schema";

const RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const RECEIPT_PURPOSE = "customer-receipt";

function secret(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) {
    throw new Error("DATA_ENCRYPTION_KEY is missing or too short.");
  }
  return value;
}

/** The outlet's address as one line for a receipt, or null when none was entered. */
function outletAddress(
  branch:
    | {
        addressLine1: string | null;
        addressLine2: string | null;
        city: string | null;
        state: string | null;
        postalCode: string | null;
      }
    | undefined,
): string | null {
  if (!branch) return null;
  const cityLine = [branch.city, [branch.state, branch.postalCode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const parts = [branch.addressLine1, branch.addressLine2, cityLine]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(", ") : null;
}

export type ReceiptTokenPayload = {
  billId: string;
  branchId: string;
  organizationId: string;
  exp: number;
};

export type ReceiptViewData = {
  restaurantName: string;
  /** The registered business name, shown on a tax invoice. Null until the restaurant has entered it. */
  legalName: string | null;
  branchName: string;
  branchAddress: string | null;
  gstin: string | null;
  billNumber: number;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  tableLabel: string;
  billDate: string;
  lines: {
    itemName: string;
    variantName: string;
    quantity: number;
    unitPricePaise: number;
    modifiers: ModifierSnapshot[];
    grossPaise: number;
    discountPaise: number;
    netPaise: number;
    taxRateName: string;
    taxRateBp: number;
    taxPaise: number;
    status: string;
  }[];
  subtotalPaise: number;
  discountPaise: number;
  serviceChargePaise: number;
  taxTotalPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  taxBreakup: TaxBreakupItem[];
  payments: {
    method: string;
    amountPaise: number;
    tenderedPaise: number | null;
    changePaise: number | null;
    reference: string | null;
    date: string;
  }[];
  expiresAt: string;
};

/**
 * Creates a signed, expiring receipt token for customers (Tech_6.6.3).
 */
export function issueReceiptToken(billId: string, branchId: string, organizationId: string): string {
  return signValue(
    { billId, branchId, organizationId },
    secret(),
    RECEIPT_PURPOSE,
    RECEIPT_TTL_MS,
  );
}

/**
 * Verifies a customer receipt token (Tech_6.6.3).
 */
export function readReceiptToken(token: string | undefined | null): ReceiptTokenPayload | null {
  const parsed = verifyValue<ReceiptTokenPayload>(token, secret(), RECEIPT_PURPOSE);
  if (!parsed || !isUuid(parsed.billId) || !isUuid(parsed.organizationId)) {
    return null;
  }
  return parsed;
}

/**
 * Loads complete printable receipt data (Tech_6.6.1, Tech_6.6.4, UX_6.6.1).
 */
export async function getReceiptViewData(
  billId: string,
  organizationId: string,
  expiresAtTimestamp?: number,
): Promise<ReceiptViewData> {
  return withScope({ orgId: organizationId, branchIds: "*" }, async (tx: Tx) => {
    const [bill] = await tx
      .select()
      .from(bills)
      .where(and(eq(bills.id, billId), eq(bills.organizationId, organizationId)))
      .limit(1);

    if (!bill) throw AppError.notFound("Receipt not found.");

    const [org] = await tx
      .select({
        name: organizations.name,
        legalName: organizations.legalName,
        gstin: organizations.gstin,
        gstRegistered: organizations.gstRegistered,
      })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    const [branch] = await tx
      .select()
      .from(branches)
      .where(eq(branches.id, bill.branchId))
      .limit(1);

    const [session] = await tx
      .select()
      .from(tableSessions)
      .where(eq(tableSessions.id, bill.tableSessionId))
      .limit(1);

    let tableLabel = "Table";
    if (session) {
      const [table] = await tx
        .select({ label: tables.label, kind: tables.kind })
        .from(tables)
        .where(eq(tables.id, session.tableId))
        .limit(1);
      // Walk-up and takeaway orders have no table, so the receipt just says which they were.
      if (table) tableLabel = table.kind === "table" ? `Table ${table.label}` : table.label;
    }

    const lines = await tx
      .select()
      .from(billLines)
      .where(eq(billLines.billId, billId));

    const billPayments = await tx
      .select()
      .from(payments)
      .where(eq(payments.billId, billId));

    const expDate = expiresAtTimestamp
      ? new Date(expiresAtTimestamp).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : new Date(Date.now() + RECEIPT_TTL_MS).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });

    return {
      restaurantName: org?.name ?? "Restaurant",
      // The registered name and GSTIN the owner entered in setup. Only a GST-registered restaurant shows a GSTIN. One GSTIN per
      // restaurant for now; one per outlet or legal entity is still to be decided (#34).
      legalName: org?.legalName?.trim() || null,
      branchName: branch?.name ?? "Main Outlet",
      branchAddress: outletAddress(branch),
      gstin: org?.gstRegistered === true ? (org.gstin?.trim() || null) : null,
      billNumber: bill.billNumber,
      invoiceNumber: bill.invoiceNumber,
      invoiceDate: bill.invoiceDate,
      tableLabel,
      billDate: bill.createdAt.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      lines: lines.map((l) => ({
        itemName: l.itemName,
        variantName: l.variantName,
        quantity: l.quantity,
        unitPricePaise: l.unitPricePaise,
        modifiers: l.modifiers,
        grossPaise: l.grossPaise,
        discountPaise: l.discountPaise,
        netPaise: l.netPaise,
        taxRateName: l.taxRateName,
        taxRateBp: l.taxRateBp,
        taxPaise: l.taxPaise,
        status: l.status,
      })),
      subtotalPaise: bill.subtotalPaise,
      discountPaise: bill.discountPaise,
      serviceChargePaise: bill.serviceChargePaise,
      taxTotalPaise: bill.taxTotalPaise,
      roundOffPaise: bill.roundOffPaise,
      totalPaise: bill.totalPaise,
      paidPaise: bill.paidPaise,
      duePaise: bill.duePaise,
      taxBreakup: bill.taxBreakup,
      payments: billPayments.map((p) => ({
        method: p.method,
        amountPaise: p.amountPaise,
        tenderedPaise: p.tenderedPaise,
        changePaise: p.changePaise,
        reference: p.reference,
        date: p.createdAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      })),
      expiresAt: expDate,
    };
  });
}
