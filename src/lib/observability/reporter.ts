import { redactValue } from "./redact";

/**
 * Error reporting behind an interface (Tech_0.5.4). The default reporter does nothing beyond the
 * structured log, so the app runs with no external account. When a Sentry DSN is configured,
 * `instrumentation.ts` installs the Sentry reporter. Personal data is scrubbed before sending.
 */
export type ReportContext = {
  requestId?: string;
  orgId?: string;
  branchId?: string;
  userId?: string;
  operation?: string;
  extra?: Record<string, unknown>;
};

export interface ErrorReporter {
  report(error: unknown, context?: ReportContext): void;
}

const noopReporter: ErrorReporter = { report() {} };

let current: ErrorReporter = noopReporter;

export function setErrorReporter(reporter: ErrorReporter): void {
  current = reporter;
}

export function reportError(error: unknown, context: ReportContext = {}): void {
  try {
    current.report(error, {
      ...context,
      extra: context.extra ? (redactValue(context.extra) as Record<string, unknown>) : undefined,
    });
  } catch {
    // Reporting must never break the request.
  }
}
