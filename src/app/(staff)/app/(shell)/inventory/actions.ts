"use server";

import { revalidatePath } from "next/cache";
import { formBool, formNumber, formNumberOr, formRupees, formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  adjustStock,
  createIngredient,
  receiveStock,
  saveBackOfficeSettings,
  saveRecipe,
  transferStock,
  updateIngredient,
  wasteStock,
  type RecipeLineInput,
} from "@/modules/inventory";

const PATH = "/app/inventory";

export const createIngredientAction = staffFormAction("inventory.createIngredientAction", async (ctx, fd) => {
  await createIngredient(ctx, formText(fd, "branchId"), {
    name: formText(fd, "name"),
    unit: formText(fd, "unit"),
    minStock: formNumberOr(fd, "minStock", 0),
    openingQuantity: formNumberOr(fd, "openingQuantity", 0),
    costPaisePerUnit: formRupees(fd, "cost", "the cost of one unit", { optional: true }) ?? 0,
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Stock item added." };
});

export const updateIngredientAction = staffFormAction("inventory.updateIngredientAction", async (ctx, fd) => {
  await updateIngredient(ctx, formText(fd, "branchId"), formText(fd, "ingredientId"), {
    name: formText(fd, "name"),
    minStock: formNumberOr(fd, "minStock", 0),
    active: formBool(fd, "active"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Saved." };
});

export const receiveStockAction = staffFormAction("inventory.receiveStockAction", async (ctx, fd) => {
  await receiveStock(ctx, formText(fd, "branchId"), {
    ingredientId: formText(fd, "ingredientId"),
    quantity: formNumber(fd, "quantity", "the quantity"),
    unitCostPaise: formRupees(fd, "cost", "the cost of one unit") ?? 0,
    note: formText(fd, "note"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Stock received." };
});

export const adjustStockAction = staffFormAction("inventory.adjustStockAction", async (ctx, fd) => {
  const result = await adjustStock(ctx, formText(fd, "branchId"), {
    ingredientId: formText(fd, "ingredientId"),
    countedQuantity: formNumber(fd, "counted", "the quantity you counted"),
    reason: formText(fd, "reason"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: result.changeMilli > 0 ? "Count saved. Stock went up." : "Count saved. Stock went down." };
});

export const wasteStockAction = staffFormAction("inventory.wasteStockAction", async (ctx, fd) => {
  await wasteStock(ctx, formText(fd, "branchId"), {
    ingredientId: formText(fd, "ingredientId"),
    quantity: formNumber(fd, "quantity", "the quantity"),
    reason: formText(fd, "reason"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Written off." };
});

export const transferStockAction = staffFormAction("inventory.transferStockAction", async (ctx, fd) => {
  await transferStock(ctx, {
    fromBranchId: formText(fd, "fromBranchId"),
    toBranchId: formText(fd, "toBranchId"),
    ingredientId: formText(fd, "ingredientId"),
    quantity: formNumber(fd, "quantity", "the quantity"),
    note: formText(fd, "note"),
  });
  revalidatePath(PATH);
  return { status: "ok", message: "Stock moved." };
});

export const saveRecipeAction = staffFormAction("inventory.saveRecipeAction", async (ctx, fd) => {
  const lines: RecipeLineInput[] = [];
  for (let i = 0; i < 40; i += 1) {
    const ingredientId = formText(fd, `ingredient_${i}`);
    const raw = formText(fd, `quantity_${i}`).trim();
    if (!ingredientId && !raw) continue;
    if (!ingredientId || !raw) continue;
    lines.push({ ingredientId, quantity: formNumber(fd, `quantity_${i}`, "the quantity") });
  }
  const result = await saveRecipe(ctx, formText(fd, "menuItemId"), lines);
  revalidatePath(`${PATH}/recipes`);
  return { status: "ok", message: result.lines === 0 ? "Recipe cleared." : "Recipe saved." };
});

export const saveBackOfficeSettingsAction = staffFormAction("inventory.saveSettingsAction", async (ctx, fd) => {
  await saveBackOfficeSettings(ctx, {
    allowNegativeStock: formBool(fd, "allowNegativeStock"),
    purchaseApprovalAbovePaise: formRupees(fd, "purchaseLimit", "the purchase limit", { optional: true }) ?? null,
    expenseApprovalAbovePaise: formRupees(fd, "expenseLimit", "the expense limit", { optional: true }) ?? null,
  });
  revalidatePath(PATH);
  revalidatePath("/app/expenses");
  revalidatePath("/app/purchases");
  return { status: "ok", message: "Limits saved." };
});
