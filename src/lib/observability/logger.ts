import pino from "pino";
import { redactValue } from "./redact";

export type LogContext = {
  requestId?: string;
  orgId?: string;
  branchId?: string;
  userId?: string;
};

const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info");

const base = pino({
  level,
  base: { service: "kaleva" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  // Defence in depth: these paths are removed even if a caller forgets to redact.
  redact: {
    paths: [
      "*.password",
      "*.token",
      "*.authorization",
      "*.cookie",
      "req.headers.cookie",
      "req.headers.authorization",
    ],
    censor: "[redacted]",
  },
});

export type Logger = {
  debug: (msg: string, data?: Record<string, unknown>) => void;
  info: (msg: string, data?: Record<string, unknown>) => void;
  warn: (msg: string, data?: Record<string, unknown>) => void;
  error: (msg: string, data?: Record<string, unknown>) => void;
  child: (ctx: LogContext) => Logger;
};

function wrap(logger: pino.Logger): Logger {
  const emit =
    (fn: "debug" | "info" | "warn" | "error") => (msg: string, data?: Record<string, unknown>) => {
      if (data) logger[fn](redactValue(data) as object, msg);
      else logger[fn](msg);
    };
  return {
    debug: emit("debug"),
    info: emit("info"),
    warn: emit("warn"),
    error: emit("error"),
    child: (ctx) => wrap(logger.child(ctx)),
  };
}

export const logger: Logger = wrap(base);
