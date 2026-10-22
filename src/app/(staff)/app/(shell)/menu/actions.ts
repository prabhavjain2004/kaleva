"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { formBool, formJson, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  applyMenuImport,
  attachGroup,
  createCategory,
  createGroup,
  createItem,
  deleteCategory,
  deleteGroup,
  deleteItem,
  detachGroup,
  duplicateItem,
  listMenuHistory,
  moveItems,
  previewMenuImport,
  renameCategory,
  reorderCategories,
  reorderItemGroups,
  reorderItems,
  resetOutletDifference,
  setCategoryStatus,
  setFeatured,
  setItemHidden,
  setItemStatus,
  setResetSoldOutDaily,
  setSchedule,
  setSoldOut,
  setSoldOutEverywhere,
  setVariantPrice,
  updateGroup,
  updateItem,
  type HistoryEntry,
  type ImportPlan,
  type SoldOutTarget,
} from "@/modules/menu";

/**
 * The menu builder's Server Actions (Tech_0.7.1). Each one takes the person and the restaurant from the session,
 * hands the form to a service that checks permission and validates again, and refreshes the page. Anything that
 * carries a list (sizes, extras, order) arrives as JSON in one field.
 */
const anything = z.unknown();
const idList = z.array(z.string().max(64)).max(500);

const refresh = () => revalidatePath("/app/menu");

/* ---------- Categories ---------- */

export const createCategoryAction = staffFormAction(
  "menu.createCategoryAction",
  async (ctx, fd) => {
    const category = await createCategory(ctx, {
      name: formText(fd, "name"),
      parentId: formText(fd, "parentId") || null,
    });
    refresh();
    return { status: "ok", message: "Category added.", data: { id: category.id } };
  },
);

export const renameCategoryAction = staffFormAction(
  "menu.renameCategoryAction",
  async (ctx, fd) => {
    await renameCategory(ctx, formText(fd, "categoryId"), formText(fd, "name"));
    refresh();
    return { status: "ok", message: "Saved." };
  },
);

export const categoryStatusAction = staffFormAction(
  "menu.categoryStatusAction",
  async (ctx, fd) => {
    const status = formText(fd, "status") === "published" ? "published" : "draft";
    await setCategoryStatus(ctx, formText(fd, "categoryId"), status);
    refresh();
    return {
      status: "ok",
      message:
        status === "published"
          ? "Published. Customers can see this now."
          : "Hidden from customers.",
    };
  },
);

export const deleteCategoryAction = staffFormAction(
  "menu.deleteCategoryAction",
  async (ctx, fd) => {
    await deleteCategory(ctx, formText(fd, "categoryId"));
    refresh();
    return { status: "ok", message: "Category removed." };
  },
);

export const reorderCategoriesAction = staffFormAction(
  "menu.reorderCategoriesAction",
  async (ctx, fd) => {
    await reorderCategories(ctx, formText(fd, "parentId") || null, formJson(fd, "ids", idList));
    refresh();
    return { status: "ok" };
  },
);

/* ---------- Dishes ---------- */

/** Creates a dish when `itemId` is empty, otherwise saves changes to it. */
export const saveItemAction = staffFormAction("menu.saveItemAction", async (ctx, fd) => {
  const payload = formJson(fd, "payload", anything) as Record<string, unknown>;
  const itemId = formText(fd, "itemId");
  const saved = itemId
    ? await updateItem(ctx, itemId, payload as never)
    : await createItem(ctx, payload as never);
  refresh();
  return { status: "ok", message: "Saved.", data: { id: saved.id } };
});

export const itemStatusAction = staffFormAction("menu.itemStatusAction", async (ctx, fd) => {
  const status = formText(fd, "status") === "published" ? "published" : "draft";
  await setItemStatus(ctx, formText(fd, "itemId"), status);
  refresh();
  return {
    status: "ok",
    message:
      status === "published" ? "Published. Customers can see this now." : "Hidden from customers.",
  };
});

export const deleteItemAction = staffFormAction("menu.deleteItemAction", async (ctx, fd) => {
  await deleteItem(ctx, formText(fd, "itemId"));
  refresh();
  return { status: "ok", message: "Dish removed." };
});

export const duplicateItemAction = staffFormAction("menu.duplicateItemAction", async (ctx, fd) => {
  const copy = await duplicateItem(ctx, formText(fd, "itemId"));
  refresh();
  return {
    status: "ok",
    message: "Copied. The copy is hidden until you publish it.",
    data: { id: copy.id },
  };
});

export const reorderItemsAction = staffFormAction("menu.reorderItemsAction", async (ctx, fd) => {
  await reorderItems(ctx, formText(fd, "categoryId"), formJson(fd, "ids", idList));
  refresh();
  return { status: "ok" };
});

/** The bulk bar (UX_3.1.4): sold out, available, hide, publish or move a chosen set of dishes. */
export const bulkItemsAction = staffFormAction("menu.bulkItemsAction", async (ctx, fd) => {
  const ids = formJson(fd, "ids", idList);
  const op = formText(fd, "op");
  if (ids.length === 0) throw AppError.validation("Choose at least one dish.");
  const branchId = formText(fd, "branchId");
  let message = "Done.";
  if (op === "move") {
    await moveItems(ctx, ids, formText(fd, "categoryId"));
    message = `${ids.length} ${ids.length === 1 ? "dish" : "dishes"} moved.`;
  } else if (op === "hide" || op === "publish") {
    for (const id of ids) await setItemStatus(ctx, id, op === "publish" ? "published" : "draft");
    message = op === "hide" ? "Hidden from customers." : "Published. Customers can see this now.";
  } else if (op === "sold_out" || op === "available") {
    for (const id of ids) await setSoldOut(ctx, branchId, { itemId: id }, op === "sold_out");
    message = op === "sold_out" ? "Marked sold out." : "Marked available.";
  } else {
    throw AppError.validation("Choose what to do with these dishes.");
  }
  refresh();
  return { status: "ok", message };
});

/* ---------- Extras groups ---------- */

export const saveGroupAction = staffFormAction("menu.saveGroupAction", async (ctx, fd) => {
  const payload = formJson(fd, "payload", anything) as never;
  const groupId = formText(fd, "groupId");
  const itemId = formText(fd, "itemId");
  const group = groupId
    ? await updateGroup(ctx, groupId, payload)
    : await createGroup(ctx, payload);
  if (!groupId && itemId) await attachGroup(ctx, itemId, group.id);
  refresh();
  return { status: "ok", message: "Saved.", data: { id: group.id } };
});

export const deleteGroupAction = staffFormAction("menu.deleteGroupAction", async (ctx, fd) => {
  await deleteGroup(ctx, formText(fd, "groupId"));
  refresh();
  return { status: "ok", message: "Group of extras removed." };
});

export const attachGroupAction = staffFormAction("menu.attachGroupAction", async (ctx, fd) => {
  await attachGroup(ctx, formText(fd, "itemId"), formText(fd, "groupId"));
  refresh();
  return { status: "ok" };
});

export const detachGroupAction = staffFormAction("menu.detachGroupAction", async (ctx, fd) => {
  await detachGroup(ctx, formText(fd, "itemId"), formText(fd, "groupId"));
  refresh();
  return { status: "ok" };
});

export const reorderItemGroupsAction = staffFormAction(
  "menu.reorderItemGroupsAction",
  async (ctx, fd) => {
    await reorderItemGroups(ctx, formText(fd, "itemId"), formJson(fd, "ids", idList));
    refresh();
    return { status: "ok" };
  },
);

/* ---------- Outlets, sold out and times ---------- */

function soldOutTarget(fd: FormData): SoldOutTarget {
  const id = formText(fd, "id");
  const kind = formText(fd, "kind");
  if (kind === "variant") return { variantId: id };
  if (kind === "modifier") return { modifierId: id };
  return { itemId: id };
}

export const soldOutAction = staffFormAction("menu.soldOutAction", async (ctx, fd) => {
  const soldOut = formBool(fd, "soldOut");
  if (formBool(fd, "everywhere")) await setSoldOutEverywhere(ctx, soldOutTarget(fd), soldOut);
  else await setSoldOut(ctx, formText(fd, "branchId"), soldOutTarget(fd), soldOut);
  refresh();
  return { status: "ok", message: soldOut ? "Marked sold out." : "Marked available." };
});

export const outletPriceAction = staffFormAction("menu.outletPriceAction", async (ctx, fd) => {
  const raw = formText(fd, "pricePaise").trim();
  await setVariantPrice(ctx, formText(fd, "branchId"), formText(fd, "variantId"), {
    pricePaise: raw === "" ? null : Number(raw),
  });
  refresh();
  return { status: "ok", message: "Saved." };
});

export const outletHiddenAction = staffFormAction("menu.outletHiddenAction", async (ctx, fd) => {
  const raw = formText(fd, "hidden");
  await setItemHidden(ctx, formText(fd, "branchId"), formText(fd, "itemId"), {
    hidden: raw === "" ? null : raw === "true",
  });
  refresh();
  return { status: "ok", message: "Saved." };
});

export const resetOutletAction = staffFormAction("menu.resetOutletAction", async (ctx, fd) => {
  const what = formText(fd, "what");
  await resetOutletDifference(
    ctx,
    formText(fd, "branchId"),
    formText(fd, "itemId"),
    formText(fd, "variantId") || null,
    what === "price" || what === "hidden" || what === "availability" ? what : "all",
  );
  refresh();
  return { status: "ok", message: "Back to the restaurant default." };
});

export const dailyResetAction = staffFormAction("menu.dailyResetAction", async (ctx, fd) => {
  await setResetSoldOutDaily(ctx, formText(fd, "branchId"), formBool(fd, "enabled"));
  refresh();
  return { status: "ok", message: "Saved." };
});

export const scheduleAction = staffFormAction("menu.scheduleAction", async (ctx, fd) => {
  const categoryId = formText(fd, "categoryId");
  const target = categoryId ? { categoryId } : { itemId: formText(fd, "itemId") };
  await setSchedule(ctx, target, formJson(fd, "windows", anything));
  refresh();
  return { status: "ok", message: "Saved." };
});

/* ---------- History, import, featured ---------- */

export const historyAction = staffFormAction<{
  entries: HistoryEntry[];
  nextCursor: string | null;
}>("menu.historyAction", async (ctx, fd) => {
  const entityId = formText(fd, "entityId");
  const cursor = formText(fd, "cursor");
  const page = await listMenuHistory(ctx, {
    limit: 20,
    ...(entityId ? { entityId } : {}),
    ...(cursor ? { cursor } : {}),
  });
  return { status: "ok", data: { entries: page.items, nextCursor: page.nextCursor } };
});

export const checkImportAction = staffFormAction<ImportPlan>(
  "menu.checkImportAction",
  async (ctx, fd) => {
    const plan = await previewMenuImport(ctx, formText(fd, "csv"));
    return { status: "ok", data: plan };
  },
);

export const applyImportAction = staffFormAction<ImportPlan>(
  "menu.applyImportAction",
  async (ctx, fd) => {
    const plan = await applyMenuImport(ctx, formText(fd, "csv"));
    refresh();
    return { status: "ok", message: `${plan.itemCount} dishes imported.`, data: plan };
  },
);

export const featuredAction = staffFormAction("menu.featuredAction", async (ctx, fd) => {
  await setFeatured(ctx, formText(fd, "branchId") || null, formJson(fd, "ids", idList));
  revalidatePath("/app/settings/public-page");
  refresh();
  return { status: "ok", message: "Saved." };
});
