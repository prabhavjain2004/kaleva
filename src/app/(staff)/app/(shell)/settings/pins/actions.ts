"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { clearStaffPin, setStaffPin, staffFormAction } from "@/modules/access";

export const setPinAction = staffFormAction(
  "settings.setPin",
  async (ctx, fd) => {
    await setStaffPin(ctx, formText(fd, "userId"), formText(fd, "pin"));
    revalidatePath("/app/settings/pins");
    return { status: "ok", message: "PIN saved." };
  },
  { sensitive: true },
);

export const clearPinAction = staffFormAction("settings.clearPin", async (ctx, fd) => {
  await clearStaffPin(ctx, formText(fd, "userId"));
  revalidatePath("/app/settings/pins");
  return { status: "ok", message: "PIN removed. They can no longer take over a device." };
});
