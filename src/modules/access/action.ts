import { errorState, isNotFoundSignal, isRedirect, type ActionState } from "@/lib/http/action";
import { registerOperation } from "@/lib/http/pipeline";
import { enforceRateLimit, RULES } from "@/lib/ratelimit";
import { requireStaffSession, requireTenantContext } from "./context";
import type { TenantContext } from "./evaluate";
import type { StaffSession } from "@/modules/identity";

/**
 * Server Actions for signed-in staff. Authentication and the organisation come from the session
 * inside the action, never from the form: nothing the browser sends can name a tenant.
 */
export function staffFormAction<T = unknown>(
  name: string,
  handler: (ctx: TenantContext, formData: FormData) => Promise<ActionState<T> | void>,
  options: { sensitive?: boolean } = {},
) {
  registerOperation({ name, kind: "action", tenantScoped: true });
  return async (_previous: ActionState<T>, formData: FormData): Promise<ActionState<T>> => {
    try {
      const ctx = await requireTenantContext();
      if (options.sensitive) await enforceRateLimit(RULES.sensitiveAction, ctx.userId);
      return (await handler(ctx, formData)) ?? { status: "ok" };
    } catch (error) {
      if (isRedirect(error) || isNotFoundSignal(error)) throw error;
      return errorState(error, name, formData) as ActionState<T>;
    }
  };
}

/** For actions that need a person but no organisation yet: choosing or creating a restaurant. */
export function sessionFormAction<T = unknown>(
  name: string,
  handler: (session: StaffSession, formData: FormData) => Promise<ActionState<T> | void>,
) {
  registerOperation({ name, kind: "action", tenantScoped: true });
  return async (_previous: ActionState<T>, formData: FormData): Promise<ActionState<T>> => {
    try {
      const session = await requireStaffSession();
      return (await handler(session, formData)) ?? { status: "ok" };
    } catch (error) {
      if (isRedirect(error) || isNotFoundSignal(error)) throw error;
      return errorState(error, name, formData) as ActionState<T>;
    }
  };
}
