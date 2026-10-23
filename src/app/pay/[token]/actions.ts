"use server";

import { revalidatePath } from "next/cache";
import { publicFormAction } from "@/lib/http/action";
import { simulateGatewayPayment, startOnlinePayment } from "@/modules/billing";

const text = (fd: FormData, key: string) =>
  typeof fd.get(key) === "string" ? (fd.get(key) as string) : "";

/** Opens the attempt for what is due. Money is not taken here: the gateway's webhook records it. */
export const startPaymentAction = publicFormAction("pay.start", async (fd) => {
  await startOnlinePayment(text(fd, "token"));
  return { status: "ok", message: "Ready to pay." };
});

/**
 * Sandbox only. Plays the gateway by sending the same signed webhook a real one would, so the real
 * recording path runs. Refused unless the sandbox is on.
 */
export const sandboxPaymentAction = publicFormAction("pay.sandbox", async (fd) => {
  const token = text(fd, "token");
  const outcome = text(fd, "outcome") === "failure" ? "failure" : "success";
  const result = await simulateGatewayPayment(token, outcome);
  revalidatePath(`/pay/${token}`);
  if (result.outcome === "recorded") return { status: "ok", message: "Payment received. Thank you." };
  return { status: "error", message: "The payment did not go through. You can try again.", code: "payment_failed" };
});
