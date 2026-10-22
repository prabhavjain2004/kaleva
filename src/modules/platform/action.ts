import { cookies } from "next/headers";
import { AppError } from "@/lib/errors";
import { errorState, isNotFoundSignal, isRedirect, type ActionState } from "@/lib/http/action";
import { registerOperation } from "@/lib/http/pipeline";
import { getPlatformSession, PLATFORM_COOKIE, type PlatformAdmin } from "./auth";

/** The signed-in Super Admin for this request, from the platform cookie only. Staff cookies are never read here. */
export async function currentPlatformAdmin(): Promise<PlatformAdmin | null> {
  return getPlatformSession((await cookies()).get(PLATFORM_COOKIE)?.value);
}

export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await currentPlatformAdmin();
  if (!admin) throw AppError.unauthenticated("Sign in to the platform console to continue.");
  return admin;
}

/** Server Actions for the Super Admin console. They authenticate inside the action with the platform realm. */
export function platformFormAction<T = unknown>(
  name: string,
  handler: (admin: PlatformAdmin, formData: FormData) => Promise<ActionState<T> | void>,
) {
  registerOperation({ name, kind: "action", tenantScoped: false });
  return async (_previous: ActionState<T>, formData: FormData): Promise<ActionState<T>> => {
    try {
      const admin = await requirePlatformAdmin();
      return (await handler(admin, formData)) ?? { status: "ok" };
    } catch (error) {
      if (isRedirect(error) || isNotFoundSignal(error)) throw error;
      return errorState(error, name, formData) as ActionState<T>;
    }
  };
}
