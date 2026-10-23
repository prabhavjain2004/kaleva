"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import { saveCategoryTranslation, saveItemTranslation } from "@/modules/translations";

export const saveTranslationAction = staffFormAction("translations.saveTranslationAction", async (ctx, fd) => {
  const kind = formText(fd, "kind");
  const id = formText(fd, "id");
  if (kind === "category") await saveCategoryTranslation(ctx, id, { name: formText(fd, "name") });
  else await saveItemTranslation(ctx, id, { name: formText(fd, "name"), description: formText(fd, "description") });
  revalidatePath("/app/settings/languages");
  return { status: "ok", message: "Saved." };
});
