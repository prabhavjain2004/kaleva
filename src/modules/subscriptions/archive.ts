import { eq } from "drizzle-orm";
import { rupees, toCsv } from "@/lib/csv";
import { registerExportBuilder, zipFiles } from "@/modules/exports";
import { forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { billLines, bills, payments, refunds } from "@/modules/billing/schema";
import { orgCustomers } from "@/modules/crm/schema";
import { expenseEntries } from "@/modules/expenses/schema";
import { menuCategories, menuItems } from "@/modules/menu/schema";
import { orders } from "@/modules/orders/schema";
import { areas, tables } from "@/modules/tables/schema";
import { stations } from "@/modules/stations/schema";
import { branches, organizations } from "@/modules/tenancy/schema";
import type { TenantDataExport } from "./types";

/**
 * The full data export (Tech_8.6.2): a zip with one JSON file describing the restaurant and a CSV
 * for each kind of record that matters when someone leaves. Built by the export job with the
 * Admin's own access, so a restaurant only ever gets its own rows (row-level security).
 */
export async function buildTenantDataArchive(
  ctx: TenantContext,
): Promise<{ fileName: string; bytes: Buffer }> {
  return forTenant(ctx, async (tx) => {
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, ctx.orgId));
    if (!org) throw new Error("Restaurant not found");

    const [branchList, stationList, areaList, tableList, categoryList, itemList] = await Promise.all([
      tx.select().from(branches),
      tx.select().from(stations),
      tx.select().from(areas),
      tx.select().from(tables),
      tx.select().from(menuCategories),
      tx.select().from(menuItems),
    ]);
    const [billList, billLineList, paymentList, refundList, orderList, customerList, expenseList] =
      await Promise.all([
        tx.select().from(bills),
        tx.select().from(billLines),
        tx.select().from(payments),
        tx.select().from(refunds),
        tx.select().from(orders),
        tx.select().from(orgCustomers),
        tx.select().from(expenseEntries),
      ]);

    const summary: TenantDataExport = {
      exportedAt: new Date().toISOString(),
      version: "2.0",
      organization: {
        id: org.id,
        name: org.name,
        outletMode: org.outletMode,
        status: org.status,
        legalName: org.legalName,
        gstin: org.gstin,
        createdAt: org.createdAt.toISOString(),
      },
      outlets: branchList.map((b) => ({
        id: b.id,
        name: b.name,
        timezone: b.timezone,
        businessDayCutoff: b.businessDayCutoff,
        status: b.status,
      })),
      stations: stationList.map((s) => ({ id: s.id, name: s.name, branchId: s.branchId })),
      areas: areaList.map((a) => ({ id: a.id, name: a.name, branchId: a.branchId })),
      tables: tableList.map((t) => ({ id: t.id, label: t.label, branchId: t.branchId, seats: t.seats })),
      categories: categoryList.map((c) => ({ id: c.id, name: c.name, status: c.status })),
      items: itemList.map((i) => ({
        id: i.id,
        name: i.name,
        categoryId: i.categoryId,
        dietaryMark: i.dietaryMark,
        status: i.status,
      })),
      billsCount: billList.length,
      ordersCount: orderList.length,
    };

    const files: Record<string, string> = {
      "restaurant.json": JSON.stringify(summary, null, 2),
      "menu_items.csv": toCsv(
        ["Id", "Name", "Category", "Dietary mark", "Status"],
        itemList.map((i) => [i.id, i.name, i.categoryId, i.dietaryMark, i.status]),
      ),
      "tables.csv": toCsv(
        ["Id", "Label", "Outlet", "Seats"],
        tableList.map((t) => [t.id, t.label, t.branchId, t.seats]),
      ),
      "orders.csv": toCsv(
        ["Id", "Outlet", "Number", "Status", "Business date", "Created"],
        orderList.map((o) => [o.id, o.branchId, o.orderNumber, o.status, o.businessDate, o.createdAt]),
      ),
      "bills.csv": toCsv(
        ["Id", "Outlet", "Invoice number", "Invoice date", "Status", "Subtotal", "Discount", "Service charge", "Tax", "Round off", "Total", "Paid"],
        billList.map((b) => [
          b.id,
          b.branchId,
          b.invoiceNumber,
          b.invoiceDate,
          b.status,
          rupees(b.subtotalPaise),
          rupees(b.discountPaise),
          rupees(b.serviceChargePaise),
          rupees(b.taxTotalPaise),
          rupees(b.roundOffPaise),
          rupees(b.totalPaise),
          rupees(b.paidPaise),
        ]),
      ),
      "bill_lines.csv": toCsv(
        ["Id", "Bill", "Item", "Size", "Quantity", "Unit price", "Gross", "Discount", "Net", "Tax", "Status"],
        billLineList.map((l) => [
          l.id,
          l.billId,
          l.itemName,
          l.variantName,
          l.quantity,
          rupees(l.unitPricePaise),
          rupees(l.grossPaise),
          rupees(l.discountPaise),
          rupees(l.netPaise),
          rupees(l.taxPaise),
          l.status,
        ]),
      ),
      "payments.csv": toCsv(
        ["Id", "Bill", "Method", "Amount", "Business date", "Reference", "Recorded"],
        paymentList.map((p) => [p.id, p.billId, p.method, rupees(p.amountPaise), p.businessDate, p.reference, p.createdAt]),
      ),
      "refunds.csv": toCsv(
        ["Id", "Bill", "Amount", "Reason", "Business date", "Recorded"],
        refundList.map((r) => [r.id, r.billId, rupees(r.amountPaise), r.reason, r.businessDate, r.createdAt]),
      ),
      "guests.csv": toCsv(
        ["Id", "Name", "Phone", "Visits", "Total spend", "Loyalty points", "Last visit"],
        customerList.map((c) => [c.id, c.name, c.phone, c.visitCount, rupees(c.totalSpendPaise), c.loyaltyBalance, c.lastVisitAt]),
      ),
      "expenses.csv": toCsv(
        ["Id", "Outlet", "Date", "Amount", "Payment status", "Note"],
        expenseList.map((e) => [e.id, e.branchId, e.expenseDate, rupees(e.amountPaise), e.paymentStatus, e.note]),
      ),
    };

    await audit(tx, {
      organizationId: ctx.orgId,
      actor: { type: "staff", id: ctx.userId },
      action: "tenant.data_exported",
      entity: { type: "organization", id: ctx.orgId },
      after: { files: Object.keys(files).length },
      requestId: ctx.requestId ?? null,
    });

    const stamp = new Date().toISOString().slice(0, 10);
    return { fileName: `kaleva-${org.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${stamp}.zip`, bytes: zipFiles(files) };
  });
}

/** Registers how the export job builds a full data export. Called at the start of the job route. */
export function registerTenantDataExportBuilder(): void {
  registerExportBuilder("tenant_data", async (ctx) => {
    if (ctx.kind !== "admin") throw new Error("Only an Admin can export all the data.");
    const { fileName, bytes } = await buildTenantDataArchive(ctx);
    return { fileName, contentType: "application/zip", bytes };
  });
}
