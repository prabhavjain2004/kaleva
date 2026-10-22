"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { publicFormAction } from "@/lib/http/action";
import { clientIp } from "@/lib/http/request";
import { acceptInvitation, acceptInvitationWithNewAccount, requireStaffSession, resolveLanding } from "@/modules/access";
import { landingForCurrentCookies } from "../../landing";
import { signInStaff } from "@/modules/identity";
import { setActiveOrganization } from "@/modules/tenancy";

const text = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");

/** A new person: the invitation proves their email, so the account is created verified, then they are signed in. */
export const acceptNewAccountAction = publicFormAction("invitation.acceptNewAccount", async (fd) => {
  const password = text(fd, "password");
  const joined = await acceptInvitationWithNewAccount(text(fd, "token"), { name: text(fd, "name"), password });
  const h = await headers();
  await signInStaff({ email: joined.email, password }, { headers: h, ip: clientIp(h) });
  redirect(await landingForCurrentCookies());
});

/** Someone who already has an account and is signed in with the invited address. */
export const acceptExistingAction = publicFormAction("invitation.acceptExisting", async (fd) => {
  const session = await requireStaffSession();
  const { organizationId } = await acceptInvitation(text(fd, "token"), session.user.id);
  await setActiveOrganization(session.sessionId, session.user.id, organizationId);
  redirect(await resolveLanding(session));
});
