import * as Sentry from "@sentry/nextjs";
import { redactValue } from "./redact";
import { setErrorReporter, type ReportContext } from "./reporter";

/**
 * Sentry adapter (Tech_0.5.4). Only initialised when a DSN is configured, so the app runs
 * without an account. Events are tagged with the environment and the git commit, and personal
 * data (emails, phones, tokens, cookies) is scrubbed before anything leaves the process.
 */
export function initSentry(dsn: string, runtime: "server" | "client"): void {
  Sentry.init({
    dsn,
    environment:
      process.env.NEXT_PUBLIC_ENVIRONMENT ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    tracesSampleRate: 0.1,
    beforeSend(event) {
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
      }
      if (event.extra) event.extra = redactValue(event.extra) as typeof event.extra;
      if (event.user) event.user = { id: event.user.id };
      return event;
    },
  });
  if (runtime === "server") {
    setErrorReporter({
      report(error: unknown, ctx?: ReportContext) {
        Sentry.withScope((scope) => {
          if (ctx?.orgId) scope.setTag("org", ctx.orgId);
          if (ctx?.operation) scope.setTag("operation", ctx.operation);
          if (ctx?.requestId) scope.setTag("request_id", ctx.requestId);
          if (ctx?.userId) scope.setUser({ id: ctx.userId });
          if (ctx?.extra) scope.setExtras(ctx.extra);
          Sentry.captureException(error);
        });
      },
    });
  }
}
