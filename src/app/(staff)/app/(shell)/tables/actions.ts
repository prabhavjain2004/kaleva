"use server";

import { revalidatePath } from "next/cache";
import { formNumber, formNumberOr, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { bulkCreateTables, createArea, createTable, deleteArea, revokeQr, rotateQr, updateTable } from "@/modules/tables";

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
