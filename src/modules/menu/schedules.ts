import { eq } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { requireUuid } from "@/lib/id";
import { type TenantContext } from "@/modules/access";
import { logChange } from "./changelog";
import { requireCatalogue } from "./guard";
import { parseInput } from "./input";
import { menuCategories, menuItems, menuSchedules } from "./schema";
import { mutateCatalogue } from "./scoped";
import { describeWindows, type ScheduleWindowView } from "./summary";

/**
 * Time-based menus (Tech_3.2.3, UX_3.2.3). A category or dish with no windows is always available. Windows
 * are evaluated in the outlet's timezone, both when the menu is shown and when an order is checked.
 */
export const MAX_WINDOWS = 8;

export const windowInputSchema = z
  .object({
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Choose at least one day.")
      .max(7)
      .transform((d) => [...new Set(d)].sort((a, b) => a - b)),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(0).max(1439),
  })
  .refine((w) => w.startMinute !== w.endMinute, {
    message: "The start and end times must be different.",
    path: ["endMinute"],
  });

export const scheduleInputSchema = z.array(windowInputSchema).max(MAX_WINDOWS);

export type ScheduleTarget =
  { categoryId: string; itemId?: undefined } | { itemId: string; categoryId?: undefined };

/** Replaces all windows of a category or dish. An empty list means "available whenever the outlet is open". */
export const setSchedule = defineService(
  "menu.setSchedule",
  async (
    ctx: TenantContext,
    target: ScheduleTarget,
    rawWindows: unknown,
  ): Promise<ScheduleWindowView[]> => {
    requireCatalogue(ctx, "menu.manage");
    const windows = parseInput(scheduleInputSchema, rawWindows);
    return mutateCatalogue(ctx, async (tx) => {
      let name: string;
      let entityType: "category" | "item";
      let entityId: string;
      if (target.categoryId !== undefined) {
        entityId = requireUuid(target.categoryId, "category");
        const [c] = await tx
          .select()
          .from(menuCategories)
          .where(eq(menuCategories.id, entityId))
          .limit(1);
        if (!c) throw AppError.notFound("We could not find that category.");
        name = c.name;
        entityType = "category";
        await tx.delete(menuSchedules).where(eq(menuSchedules.categoryId, entityId));
      } else {
        entityId = requireUuid(target.itemId, "dish");
        const [i] = await tx.select().from(menuItems).where(eq(menuItems.id, entityId)).limit(1);
        if (!i) throw AppError.notFound("We could not find that dish.");
        name = i.name;
        entityType = "item";
        await tx.delete(menuSchedules).where(eq(menuSchedules.itemId, entityId));
      }
      for (const w of windows) {
        await tx.insert(menuSchedules).values({
          organizationId: ctx.orgId,
          categoryId: entityType === "category" ? entityId : null,
          itemId: entityType === "item" ? entityId : null,
          days: w.days,
          startMinute: w.startMinute,
          endMinute: w.endMinute,
        });
      }
      await logChange(tx, ctx, {
        entityType,
        entityId,
        entityName: name,
        action: windows.length === 0 ? "schedule_cleared" : "schedule_set",
        after: { when: describeWindows(windows) },
      });
      return windows;
    });
  },
);
