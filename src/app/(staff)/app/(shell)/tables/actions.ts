"use server";

import { revalidatePath } from "next/cache";
import { formNumber, formNumberOr, formText } from "@/lib/http/form";
import { assignWaiterToTable, staffFormAction, unassignWaiterFromTable } from "@/modules/access";
import { bulkCreateTables, markTableCleaned, createArea, createTable, deleteArea, revokeQr, rotateQr, updateTable } from "@/modules/tables";
import {
  acknowledgeServiceRequest,
  isTableCloseReason,
  manualCloseTableSession,
  resolveServiceRequest,
  transferTableSession,
  unlockTableOrdering,
} from "@/modules/orders";

export const createAreaAction = staffFormAction("tables.createAreaAction", async (ctx, fd) => {
  await createArea(ctx, formText(fd, "branchId"), formText(fd, "name"));
  revalidatePath("/app/tables");
  return { status: "ok", message: "Area added." };
});

export const deleteAreaAction = staffFormAction("tables.deleteAreaAction", async (ctx, fd) => {
  await deleteArea(ctx, formText(fd, "areaId"));
  revalidatePath("/app/tables");
  return { status: "ok", message: "Area removed. Its tables are still there." };
});

/** "Add one" or "Add many" (UX_2.4.1). */
export const addTablesAction = staffFormAction("tables.addTablesAction", async (ctx, fd) => {
  const branchId = formText(fd, "branchId");
  const areaId = formText(fd, "areaId") || null;
  const seats = formNumberOr(fd, "seats", 4);
  if (formText(fd, "mode") === "many") {
    const { created } = await bulkCreateTables(ctx, branchId, {
      prefix: formText(fd, "prefix"),
      from: formNumber(fd, "from", "the first table"),
      to: formNumber(fd, "to", "the last table"),
      seats,
      areaId,
    });
    revalidatePath("/app/tables");
    return { status: "ok", message: `${created} tables added, each with its own QR code.` };
  }
  await createTable(ctx, branchId, { label: formText(fd, "label"), seats, areaId });
  revalidatePath("/app/tables");
  return { status: "ok", message: "Table added with its QR code." };
});

export const updateTableAction = staffFormAction("tables.updateTableAction", async (ctx, fd) => {
  const status = formText(fd, "status");
  await updateTable(ctx, formText(fd, "tableId"), {
    label: formText(fd, "label"),
    seats: formNumber(fd, "seats", "seats"),
    areaId: formText(fd, "areaId") || null,
    status: status === "disabled" ? "disabled" : "enabled",
  });
  revalidatePath("/app/tables");
  return { status: "ok", message: "Table saved." };
});

export const rotateQrAction = staffFormAction(
  "tables.rotateQrAction",
  async (ctx, fd) => {
    await rotateQr(ctx, formText(fd, "tableId"));
    revalidatePath("/app/tables");
    return { status: "ok", message: "New QR code ready. The old code no longer works for new scans." };
  },
  { sensitive: true },
);

export const revokeQrAction = staffFormAction(
  "tables.revokeQrAction",
  async (ctx, fd) => {
    await revokeQr(ctx, formText(fd, "tableId"));
    revalidatePath("/app/tables");
    return { status: "ok", message: "QR code switched off." };
  },
  { sensitive: true },
);

export const transferTableAction = staffFormAction(
  "tables.transferTableAction",
  async (ctx, fd) => {
    const sessionId = formText(fd, "sessionId");
    const targetTableId = formText(fd, "targetTableId");

    await transferTableSession(ctx, sessionId, targetTableId);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/orders");

    return { status: "ok", message: "Table session transferred successfully." };
  },
  { sensitive: true },
);

export const manualCloseTableAction = staffFormAction(
  "tables.manualCloseTableAction",
  async (ctx, fd) => {
    const sessionId = formText(fd, "sessionId");
    const reason = formText(fd, "reason");
    const note = formText(fd, "note") || undefined;
    // The reason must be one of the short list the screen offers, so closes can be counted and grouped (issue #74).
    if (!isTableCloseReason(reason)) {
      return { status: "error", message: "Choose why the table is being closed." };
    }

    const result = await manualCloseTableSession(ctx, sessionId, reason, note);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/orders");

    return {
      status: "ok",
      message: [
        `Table closed. Written off ₹${(result.unpaidPaise / 100).toFixed(2)} unpaid.`,
        result.declinedOrders > 0 ? `${result.declinedOrders} waiting ${result.declinedOrders === 1 ? "order was" : "orders were"} declined.` : "",
        result.cancelledOrders > 0 ? `${result.cancelledOrders} ${result.cancelledOrders === 1 ? "order was" : "orders were"} cancelled.` : "",
        result.refundDuePaise > 0 ? `Refund the guest ₹${(result.refundDuePaise / 100).toFixed(2)} for cancelled food they had paid for.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    };
  },
  { sensitive: true },
);

/** Sets or clears the waiter who looks after a table (issue #75). An empty choice takes the waiter off. */
export const setTableWaiterAction = staffFormAction(
  "tables.setTableWaiterAction",
  async (ctx, fd) => {
    const tableId = formText(fd, "tableId");
    const userId = formText(fd, "userId");
    if (userId) await assignWaiterToTable(ctx, tableId, userId);
    else await unassignWaiterFromTable(ctx, tableId);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    return { status: "ok", message: userId ? "Waiter assigned." : "Waiter removed from the table." };
  },
  { sensitive: true },
);

/** Staff say a table has been cleaned (issue #80). */
export const markTableCleanedAction = staffFormAction("tables.markTableCleanedAction", async (ctx, fd) => {
  await markTableCleaned(ctx, formText(fd, "tableId"));
  revalidatePath("/app/tables");
  revalidatePath("/app/pos");
  return { status: "ok", message: "Table marked cleaned." };
});

export const unlockTableOrderingAction = staffFormAction(
  "tables.unlockTableOrderingAction",
  async (ctx, fd) => {
    const sessionId = formText(fd, "sessionId");

    await unlockTableOrdering(ctx, sessionId);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/orders");

    return { status: "ok", message: "Table ordering unlocked." };
  },
);

export const acknowledgeServiceRequestAction = staffFormAction(
  "tables.acknowledgeServiceRequestAction",
  async (ctx, fd) => {
    const requestId = formText(fd, "requestId");

    await acknowledgeServiceRequest(ctx, requestId);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/orders");

    return { status: "ok", message: "Marked on the way." };
  },
);

export const resolveServiceRequestAction = staffFormAction(
  "tables.resolveServiceRequestAction",
  async (ctx, fd) => {
    const requestId = formText(fd, "requestId");

    await resolveServiceRequest(ctx, requestId);
    revalidatePath("/app/tables");
    revalidatePath("/app/dashboard");
    revalidatePath("/app/orders");

    return { status: "ok", message: "Service request completed." };
  },
);

