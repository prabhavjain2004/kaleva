"use server";

import { publicFormAction } from "@/lib/http/action";
import { submitFeedback } from "@/modules/crm";

/** A guest rates a visit from the receipt link. The link is the proof; one rating per bill. */
export const submitFeedbackAction = publicFormAction("guest.submitFeedback", async (fd) => {
  const text = (key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");
  await submitFeedback(text("token"), Number(text("rating")), text("comment"));
  return { status: "ok", message: "Thank you for telling us." };
});
