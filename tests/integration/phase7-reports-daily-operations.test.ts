import { beforeAll, describe, expect, it } from "vitest";
import {
  createCategory,
  createItem,
  setCategoryStatus,
  setItemStatus,
  type ItemView,
} from "@/modules/menu";
import { confirmOrder, getTableBoard, placeOrder, type TableContext } from "@/modules/orders";
import { createTable, getTableQr } from "@/modules/tables";
import { addTaxRate, saveTaxDetails, saveServiceCharge } from "@/modules/taxes";
import {
  applyDiscount,
  compBillLine,
  getOrCreateBillForSession,
  issueRefund,
  recordPayment,
} from "@/modules/billing";
import {
  closeDay,
  exportReportCsv,
  type ReportExportResult,
  getDailyCloseStatus,
  getDiscountsAndVoidsReport,
  getItemPerformanceReport,
  getOverviewReport,
  getPaymentMethodsReport,
  reopenDay,
} from "@/modules/reports";
import { businessDate as businessDateAt } from "@/lib/time";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
let A: Tenant;
let starterItem: ItemView;
let mainItem: ItemView;
let table1: TableContext & { token: string };

async function setupTable(tenant: Tenant, label: string) {
  const table = await createTable(tenant.ownerCtx, tenant.branchId, { label, seats: 4 });
  const qr = await getTableQr(tenant.ownerCtx, table.id);
  const token = qr.url.split("/t/")[1] as string;
  return {
    organizationId: tenant.orgId,
    branchId: tenant.branchId,
    tableId: table.id,
    test: false,
    token,
  };
}

beforeAll(async () => {
  harness.db();
  A = await makeTenant("p7-reports");

  // Configure GST and Service charge
  await addTaxRate(A.ownerCtx, { name: "GST 5%", ratePercent: 5 });
  await saveTaxDetails(A.ownerCtx, {
    gstRegistered: true,
    legalName: "Kaleva Operations Pvt Ltd",
    gstin: "27AAPFU0939F1ZV",
  });
  await saveServiceCharge(A.ownerCtx, A.branchId, {
    enabled: true,
    ratePercent: 5,
    taxable: false,
  });

  const catStarters = await createCategory(A.ownerCtx, { name: "Starters" });
  const catMains = await createCategory(A.ownerCtx, { name: "Main Course" });

  starterItem = await createItem(A.ownerCtx, {
    categoryId: catStarters.id,
    name: "Paneer Tikka",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Standard", pricePaise: 25000 }], // ₹250
  });

  mainItem = await createItem(A.ownerCtx, {
    categoryId: catMains.id,
    name: "Dum Biryani",
    dietaryMark: "veg",
    taxRateName: "GST 5%",
    variants: [{ name: "Regular", pricePaise: 35000 }], // ₹350
  });

  await setCategoryStatus(A.ownerCtx, catStarters.id, "published");
  await setCategoryStatus(A.ownerCtx, catMains.id, "published");
  await setItemStatus(A.ownerCtx, starterItem.id, "published");
  await setItemStatus(A.ownerCtx, mainItem.id, "published");

  table1 = await setupTable(A, "R-01");
});

/** These reports are far below the row limit, so they come back at once rather than as a job. */
function direct(result: ReportExportResult): { filename: string; csv: string } {
  if (result.queued) throw new Error("Expected the export to be returned directly");
  return result;
}

describe("Phase 7 — Reports & Daily Operations", () => {
  // The outlet's own business day (Asia/Kolkata, 04:00 cut-off by default), not the UTC date (issue #47).
  const today = businessDateAt(new Date());
  let cashPaymentId: string;

  it("sets up orders, bill, discounts, and payments", async () => {
    // 1. Customer places order
    const placeResult = await placeOrder(table1, null, `p7-key-${Date.now()}`, {
      cart: {
        lines: [
          {
            itemId: starterItem.id,
            variantId: starterItem.variants[0]!.id,
            quantity: 2, // 2 * 250 = ₹500
            notes: "Extra mint chutney",
          },
          {
            itemId: mainItem.id,
            variantId: mainItem.variants[0]!.id,
            quantity: 1, // 1 * 350 = ₹350
          },
        ],
      },
      customer: { name: "Reports Guest", phone: "9876543210" },
    });

    const orderId = placeResult.order.id;
    // 2. Staff confirms order
    await confirmOrder(A.ownerCtx, orderId);

    // 3. Bill session
    const board = await getTableBoard(A.ownerCtx, A.branchId);
    const session = board.find((t) => t.tableId === table1.tableId);
    expect(session?.sessionId).toBeTruthy();
    const sessionId = session!.sessionId!;

    const bill = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    expect(bill.subtotalPaise).toBe(85000); // ₹850

    // 4. Comp one starter line
    const starterLine = bill.lines.find((l) => l.itemName === "Paneer Tikka");
    expect(starterLine).toBeDefined();
    await compBillLine(A.ownerCtx, bill.id, starterLine!.id, "Chef special comp");

    // 5. Apply 10% discount on bill
    await applyDiscount(A.ownerCtx, bill.id, {
      type: "percent",
      percentBp: 1000, // 10%
      reason: "Guest Courtesy",
    });

    // 6. Record payments (Cash ₹200 + UPI remaining)
    const pay1 = await recordPayment(A.ownerCtx, bill.id, {
      method: "cash",
      amountPaise: 20000, // ₹200
      idempotencyKey: `p7-pay-cash-${Date.now()}`,
    });
    cashPaymentId = pay1.paymentId;

    // Settle remaining amount with UPI
    const billAfterPay1 = await getOrCreateBillForSession(A.ownerCtx, sessionId);
    if (billAfterPay1.duePaise > 0) {
      await recordPayment(A.ownerCtx, bill.id, {
        method: "upi_manual",
        amountPaise: billAfterPay1.duePaise,
        idempotencyKey: `p7-pay-upi-${Date.now()}`,
      });
    }

    // 7. Issue partial refund on cash payment for ₹50
    await issueRefund(A.ownerCtx, bill.id, {
      paymentId: cashPaymentId,
      amountPaise: 5000, // ₹50
      reason: "Item returned by guest",
    });
  });

  it("7.1 & 7.3: computes Overview Report KPIs and daily trend", async () => {
    const report = await getOverviewReport(A.ownerCtx, {
      branchId: A.branchId,
      from: today,
      to: today,
    });

    expect(report.totalBillsCount).toBeGreaterThanOrEqual(1);
    expect(report.grossSalesPaise).toBe(85000);
    expect(report.discountsPaise).toBeGreaterThan(0);
    expect(report.netSalesPaise).toBe(report.grossSalesPaise - report.discountsPaise);
    expect(report.taxesPaise).toBeGreaterThanOrEqual(0);
    expect(report.serviceChargePaise).toBeGreaterThanOrEqual(0);
    expect(report.totalBilledPaise).toBe(
      report.netSalesPaise + report.taxesPaise + report.serviceChargePaise + report.roundOffPaise,
    );
    expect(report.collectedPaise).toBeGreaterThan(0);
    expect(report.refundedPaise).toBe(5000);
    expect(report.netCollectedPaise).toBe(report.collectedPaise - report.refundedPaise);
    expect(report.aovPaise).toBe(Math.round(report.totalBilledPaise / report.totalBillsCount));

    // Daily trend check
    expect(report.dailyTrend.length).toBeGreaterThanOrEqual(1);
    const todayTrend = report.dailyTrend.find((d) => d.date === today);
    expect(todayTrend).toBeDefined();
    expect(todayTrend!.totalBilledPaise).toBe(report.totalBilledPaise);
  });

  it("7.3: computes Item & Category Performance rankings", async () => {
    const itemReport = await getItemPerformanceReport(A.ownerCtx, {
      branchId: A.branchId,
      from: today,
      to: today,
    });

    expect(itemReport.items.length).toBeGreaterThanOrEqual(2);
    const paneer = itemReport.items.find((i) => i.itemName === "Paneer Tikka");
    const biryani = itemReport.items.find((i) => i.itemName === "Dum Biryani");
    expect(paneer).toBeDefined();
    expect(paneer!.quantitySold).toBe(2);
    expect(biryani).toBeDefined();
    expect(biryani!.quantitySold).toBe(1);

    expect(itemReport.categories.length).toBeGreaterThanOrEqual(2);
    const starterCat = itemReport.categories.find((c) => c.categoryName === "Starters");
    const mainCat = itemReport.categories.find((c) => c.categoryName === "Main Course");
    expect(starterCat).toBeDefined();
    expect(mainCat).toBeDefined();
    expect(starterCat!.sharePercent + mainCat!.sharePercent).toBeGreaterThanOrEqual(95);
  });

  it("7.3: computes Payment Methods tender share", async () => {
    const payReport = await getPaymentMethodsReport(A.ownerCtx, {
      branchId: A.branchId,
      from: today,
      to: today,
    });

    const cash = payReport.methods.find((m) => m.method === "cash");
    const upi = payReport.methods.find((m) => m.method === "upi_manual");
    expect(cash).toBeDefined();
    expect(cash!.amountPaise).toBe(20000); // ₹200 collected
    expect(cash!.count).toBe(1);

    expect(upi).toBeDefined();
    expect(upi!.count).toBe(1);
    expect(payReport.totalCollectedPaise).toBe(cash!.amountPaise + upi!.amountPaise);
  });

  it("7.3: computes Discounts & Voids audit summaries", async () => {
    const discReport = await getDiscountsAndVoidsReport(A.ownerCtx, {
      branchId: A.branchId,
      from: today,
      to: today,
    });

    expect(discReport.summary.percentDiscountsCount).toBeGreaterThanOrEqual(1);
    expect(discReport.summary.percentDiscountsPaise).toBeGreaterThan(0);
    expect(discReport.summary.compsCount).toBeGreaterThanOrEqual(1);
    expect(discReport.summary.compsPaise).toBeGreaterThan(0);

    expect(discReport.adjustments.length).toBeGreaterThanOrEqual(2);
    const courtesyAdj = discReport.adjustments.find((a) => a.reason === "Guest Courtesy");
    expect(courtesyAdj).toBeDefined();
    expect(courtesyAdj!.appliedById).toBe(A.ownerCtx.userId);
  });

  it("7.2: Daily Close Wizard: status check, closing with variance, and admin reopen", async () => {
    // 1. Initial status: open
    const statusBefore = await getDailyCloseStatus(A.ownerCtx, A.branchId, today);
    expect(statusBefore.isClosed).toBe(false);
    expect(statusBefore.status).toBe("open");
    // Expected cash = ₹200 collected - ₹50 refunded = ₹150 (15000 paise)
    expect(statusBefore.expectedCashPaise).toBe(15000);

    // 2. Close business day with counted cash ₹160 (16000 paise -> +₹10 surplus)
    const closeRes = await closeDay(A.ownerCtx, {
      branchId: A.branchId,
      businessDate: today,
      countedCashPaise: 16000,
      notes: "Shift closed on time. ₹10 extra change.",
    });

    expect(closeRes.success).toBe(true);
    expect(closeRes.expectedCashPaise).toBe(15000);
    expect(closeRes.countedCashPaise).toBe(16000);
    expect(closeRes.variancePaise).toBe(1000); // +1000 paise surplus

    // 3. Status after close: closed
    const statusAfter = await getDailyCloseStatus(A.ownerCtx, A.branchId, today);
    expect(statusAfter.isClosed).toBe(true);
    expect(statusAfter.status).toBe("closed");
    expect(statusAfter.variancePaise).toBe(1000);
    expect(statusAfter.countedCashPaise).toBe(16000);
    expect(statusAfter.notes).toBe("Shift closed on time. ₹10 extra change.");

    // 4. Attempting to close again while closed fails
    await expect(
      closeDay(A.ownerCtx, {
        branchId: A.branchId,
        businessDate: today,
        countedCashPaise: 16000,
      }),
    ).rejects.toThrow("This business day is already closed.");

    // 5. Non-admin staff cannot reopen
    const staffCtx = { ...A.ownerCtx, kind: "staff" as const };
    await expect(
      reopenDay(staffCtx, {
        branchId: A.branchId,
        businessDate: today,
        reason: "Staff wanting to fix bill",
      }),
    ).rejects.toThrow("Only Administrators can reopen a closed business day.");

    // 6. Admin reopens day
    const reopenRes = await reopenDay(A.ownerCtx, {
      branchId: A.branchId,
      businessDate: today,
      reason: "Manager authorization to adjust split bill",
    });

    expect(reopenRes.success).toBe(true);
    const statusReopened = await getDailyCloseStatus(A.ownerCtx, A.branchId, today);
    expect(statusReopened.isClosed).toBe(false);
    expect(statusReopened.status).toBe("reopened");
    expect(statusReopened.reopenReason).toBe("Manager authorization to adjust split bill");
  });

  it("7.4: exports CSV streams for sales, items, payments, and discounts", async () => {
    // 1. Sales CSV
    const salesExport = direct(await exportReportCsv(A.ownerCtx, "sales", {
      branchId: A.branchId,
      from: today,
      to: today,
    }));
    expect(salesExport.filename).toMatch(/kaleva-sales-.*\.csv/);
    expect(salesExport.csv).toContain(
      "Date,Bills Count,Net Sales (₹),Total Billed (₹),Collected (₹)",
    );
    expect(salesExport.csv).toContain(today);

    // 2. Items CSV
    const itemsExport = direct(await exportReportCsv(A.ownerCtx, "items", {
      branchId: A.branchId,
      from: today,
      to: today,
    }));
    expect(itemsExport.filename).toMatch(/kaleva-items-.*\.csv/);
    expect(itemsExport.csv).toContain(
      "Item Name,Variant,Quantity Sold,Gross (₹),Discount (₹),Net (₹)",
    );
    expect(itemsExport.csv).toContain("Paneer Tikka");
    expect(itemsExport.csv).toContain("Dum Biryani");

    // 3. Payments CSV
    const paymentsExport = direct(await exportReportCsv(A.ownerCtx, "payments", {
      branchId: A.branchId,
      from: today,
      to: today,
    }));
    expect(paymentsExport.filename).toMatch(/kaleva-payments-.*\.csv/);
    expect(paymentsExport.csv).toContain(
      "Payment Method,Transactions Count,Amount Collected (₹),Share (%)",
    );
    expect(paymentsExport.csv).toContain("CASH");
    expect(paymentsExport.csv).toContain("UPI");

    // 4. Discounts CSV
    const discountsExport = direct(await exportReportCsv(A.ownerCtx, "discounts", {
      branchId: A.branchId,
      from: today,
      to: today,
    }));
    expect(discountsExport.filename).toMatch(/kaleva-discounts-.*\.csv/);
    expect(discountsExport.csv).toContain("Date,Adjustment Type,Amount (₹),Reason,Bill ID");
    expect(discountsExport.csv).toContain("Guest Courtesy");
  });
});
