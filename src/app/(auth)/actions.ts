"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { publicFormAction } from "@/lib/http/action";
import { registerOperation } from "@/lib/http/pipeline";
import { landingForCurrentCookies } from "./landing";
import { isAppError } from "@/lib/errors";
import { clientIp } from "@/lib/http/request";
import {
  requestPasswordReset,
  resendVerification,
  resetPassword,
  signInStaff,
  signOutStaff,
  signUpStaff,
  startGoogleSignIn,
} from "@/modules/identity";

/** Only same-site paths inside the staff app are accepted as a place to return to. */
function safeNext(value: FormDataEntryValue | null): string {
  if (typeof value !== "string") return "/app";
  const allowed = value.startsWith("/app") || value.startsWith("/accept/");
  if (!allowed || value.startsWith("//") || value.includes("\\")) return "/app";
  return value;
}

async function context() {
  const h = await headers();
  return { headers: h, ip: clientIp(h) };
}

const text = (fd: FormData, key: string) => (typeof fd.get(key) === "string" ? (fd.get(key) as string) : "");

export const signInAction = publicFormAction("auth.signIn", async (fd) => {
  const email = text(fd, "email");
  try {
    await signInStaff({ email, password: text(fd, "password") }, await context());
  } catch (error) {
    if (isAppError(error) && error.details?.["reason"] === "email_not_verified") {
      redirect(`/check-email?email=${encodeURIComponent(email)}&resent=1`);
    }
    throw error;
  }
  const next = safeNext(fd.get("next"));
  redirect(next === "/app" ? await landingForCurrentCookies() : next);
});

export const signUpAction = publicFormAction("auth.signUp", async (fd) => {
  const { email } = await signUpStaff(
    { name: text(fd, "name"), email: text(fd, "email"), password: text(fd, "password") },
    await context(),
  );
  redirect(`/check-email?email=${encodeURIComponent(email)}`);
});

/** "Continue with Google", on both the sign-in and the sign-up page. A new person gets an account on the way back. */
export const googleAction = publicFormAction("auth.google", async (fd) => {
  const { url } = await startGoogleSignIn(safeNext(fd.get("next")), await context());
  redirect(url);
});

export const resendVerificationAction = publicFormAction("auth.resendVerification", async (fd) => {
  await resendVerification({ email: text(fd, "email") }, await context());
  return { status: "ok", message: "We sent a new link. It may take a minute to arrive." };
});

export const forgotPasswordAction = publicFormAction("auth.forgotPassword", async (fd) => {
  await requestPasswordReset({ email: text(fd, "email") }, await context());
  return { status: "ok", message: "If that email has an account, a reset link is on its way." };
});

export const resetPasswordAction = publicFormAction("auth.resetPassword", async (fd) => {
  await resetPassword({ token: text(fd, "token"), password: text(fd, "password") }, await context());
  redirect("/sign-in?reset=1");
});

export const signOutAction = publicFormAction("auth.signOut", async () => {
  await signOutStaff(await headers());
  redirect("/sign-in");
});

/** For a plain sign-out form (no state). Registered like every other action. */
registerOperation({ name: "auth.signOutNow", kind: "action", tenantScoped: false });
export async function signOutNow(): Promise<void> {
  await signOutStaff(await headers());
  redirect("/sign-in");
}
