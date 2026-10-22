import { and, eq } from "drizzle-orm";
import { registerChecklistProbe } from "@/modules/onboarding";
import { menuCategories, menuItems } from "./schema";

/**
 * The setup checklist item "Menu" is done when a guest could see at least one dish: a published dish in a published
 * category (Tech_2.7.1). Registered once when the menu module loads.
 */
registerChecklistProbe("menu", async (tx) => {
  const [row] = await tx
    .select({ id: menuItems.id })
    .from(menuItems)
    .innerJoin(menuCategories, eq(menuCategories.id, menuItems.categoryId))
    .where(and(eq(menuItems.status, "published"), eq(menuCategories.status, "published")))
    .limit(1);
  return row !== undefined;
});
