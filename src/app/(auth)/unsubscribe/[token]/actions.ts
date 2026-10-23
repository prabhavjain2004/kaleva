"use server";

import { publicFormAction } from "@/lib/http/action";
import { unsubscribeByToken } from "@/modules/mail";

/** The emailed link is the proof of who is asking, so no sign-in is needed (Tech_7.6.2). */
export const unsubscribeAction = publicFormAction("mail.unsubscribe", async (fd) => {
  const token = typeof fd.get("token") === "string" ? (fd.get("token") as string) : "";
  await unsubscribeByToken(token);
  return { status: "ok", message: "Done. You will not get these emails any more." };
});
