"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { staffFormAction } from "@/modules/access";
import { createDashboard, deleteDashboard, updateDashboard } from "@/modules/dashboards";

const text = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");

const payloadSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().max(200),
  visibility: z.enum(["shared", "private"]),
  widgets: z.array(z.unknown()).max(100),
});

/** Creates or changes a dashboard. The service checks who may do it and every widget against the catalogue. */
export const saveDashboardAction = staffFormAction("dashboards.saveDashboardAction", async (ctx, fd) => {
  let raw: unknown;
  try {
    raw = JSON.parse(text(fd, "payload"));
  } catch {
    throw AppError.validation("The form could not be read. Reload the page and try again.");
  }
  const parsed = payloadSchema.safeParse(raw);
  if (!parsed.success) throw AppError.validation("Check the dashboard and try again.");
  const { id, ...input } = parsed.data;
  const saved = id ? await updateDashboard(ctx, id, input) : await createDashboard(ctx, input);
  revalidatePath("/app/business");
  redirect(`/app/business?d=${saved.id}`);
});

export const deleteDashboardAction = staffFormAction("dashboards.deleteDashboardAction", async (ctx, fd) => {
  const id = z.uuid().safeParse(text(fd, "id"));
  if (!id.success) throw AppError.validation("We could not find that dashboard.");
  await deleteDashboard(ctx, id.data);
  revalidatePath("/app/business");
  redirect("/app/business");
});
