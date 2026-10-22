import { randomUUID } from "node:crypto";
import { isAppError, toErrorResponse, type FieldErrors } from "../errors";
import { logger } from "../observability/logger";
import { reportError } from "../observability/reporter";
import { registerOperation } from "./pipeline";

/**
 * Server Actions that back forms (Tech_0.7.1). Each one registers itself in the tenant-isolation
 * registry, authenticates inside the action (a Server Action is a public endpoint), and returns a
 * plain state object the form can show: field errors next to fields, one message otherwise.
 */
export type ActionState<T = unknown> =
  | { status: "idle" }
  | { status: "ok"; message?: string; data?: T }
  | {
      status: "error";
      message: string;
      fields?: FieldErrors;
      /** What was typed, so a form keeps its text after an error. Secrets are never included. */
      values?: Record<string, string>;
      code?: string;
      retryAfterSec?: number;
    };

export const IDLE: ActionState = { status: "idle" };

const SECRET_FIELD = /(pass|token|code|secret)/i;

function typedValues(formData?: FormData): Record<string, string> | undefined {
  if (!formData) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !SECRET_FIELD.test(k)) out[k] = v.slice(0, 200);
  return out;
}

export function errorState(error: unknown, name = "action", formData?: FormData): ActionState<never> {
  const requestId = randomUUID();
  if (!isAppError(error)) {
    logger.error("action failed", { operation: name, requestId, error: error instanceof Error ? error.message : String(error) });
    reportError(error, { operation: name, requestId });
  }
  const { body } = toErrorResponse(error);
  const retry = isAppError(error) ? (error.details?.["retryAfterSec"] as number | undefined) : undefined;
  return {
    status: "error",
    message: body.error.message,
    ...(body.error.fields ? { fields: body.error.fields } : {}),
    ...(typedValues(formData) ? { values: typedValues(formData) } : {}),
    code: body.error.code,
    ...(retry ? { retryAfterSec: retry } : {}),
  };
}

/** Next.js implements redirect() by throwing. It must pass through untouched. */
export function isRedirect(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT");
}

export function isNotFoundSignal(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_HTTP_ERROR_FALLBACK");
}

export function formValues(formData: FormData, keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = formData.get(k);
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

/** An action that needs no organisation: sign-in, sign-up, password reset, accepting an invitation. */
export function publicFormAction<T = unknown>(
  name: string,
  handler: (formData: FormData) => Promise<ActionState<T> | void>,
  options: { reason?: string } = {},
) {
  registerOperation({ name, kind: "action", tenantScoped: false });
  void options;
  return async (_previous: ActionState<T>, formData: FormData): Promise<ActionState<T>> => {
    try {
      return (await handler(formData)) ?? { status: "ok" };
    } catch (error) {
      if (isRedirect(error) || isNotFoundSignal(error)) throw error;
      return errorState(error, name, formData) as ActionState<T>;
    }
  };
}
