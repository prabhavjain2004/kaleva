"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { serverEnv } from "@/lib/env";
import { formText } from "@/lib/http/form";
import {
  ACTING_COOKIE,
  actingCookieOptions,
  issueActingToken,
  requireStaffSession,
  staffFormAction,
  verifyStaffPin,
} from "@/modules/access";

/**
 * Taking over a shared device with a PIN (PRD section 2.1 C). The PIN is checked on the server, a wrong PIN is counted and
 * locks after five tries, and success sets a signed cookie tied to the sign-in of this device.
 */
export const switchStaffAction = staffFormAction(
  "access.switchStaff",
  async (ctx, fd) => {
    const session = await requireStaffSession();
    const person = await verifyStaffPin(ctx, { userId: formText(fd, "userId"), pin: formText(fd, "pin") });
    const token = issueActingToken({ sessionId: session.sessionId, organizationId: ctx.orgId, userId: person.userId });
    (await cookies()).set(ACTING_COOKIE, token, actingCookieOptions(serverEnv().APP_URL.startsWith("https://")));
    redirect("/app");
  },
  { sensitive: true },
);

/** Goes back to the account the device was signed in with. */
export const lockDeviceAction = staffFormAction("access.lockDevice", async () => {
  (await cookies()).delete(ACTING_COOKIE);
  redirect("/app");
});
