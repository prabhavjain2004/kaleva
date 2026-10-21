import type { Instrumentation } from "next";

export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (dsn && process.env.NEXT_RUNTIME === "nodejs") {
    const { initSentry } = await import("@/lib/observability/sentry");
    initSentry(dsn, "server");
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const { reportError } = await import("@/lib/observability/reporter");
  const { logger } = await import("@/lib/observability/logger");
  const message = error instanceof Error ? error.message : String(error);
  logger.error("request error", { path: request.path, route: context.routePath, error: message });
  reportError(error, { operation: `render:${context.routePath}` });
};
