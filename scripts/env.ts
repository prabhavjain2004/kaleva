import { config } from "dotenv";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { deriveDbUrls, type DbUrls } from "../src/lib/db/urls";

// Both files are loaded for every script: .env (owner supplied) and .env.local (generated secrets).
config({ path: [".env.local", ".env"], quiet: true });
neonConfig.webSocketConstructor = ws;

/** Appends a generated secret to .env.local (git-ignored) if it is not set yet. Never prints the value. */
export function ensureLocalSecret(name: string, bytes = 24): string {
  const existing = process.env[name];
  if (existing) return existing;
  const value = randomBytes(bytes).toString("hex");
  const file = ".env.local";
  const prefix = existsSync(file) && !readFileSync(file, "utf8").endsWith("\n") ? "\n" : "";
  appendFileSync(file, `${prefix}${name}=${value}\n`);
  process.env[name] = value;
  console.log(`generated ${name} into .env.local`);
  return value;
}

export function dbUrls(): DbUrls {
  return deriveDbUrls(process.env);
}

export function poolFor(url: string, max = 2): Pool {
  return new Pool({ connectionString: url, max });
}

// Scripts never print a stack or the failing SQL: a driver error can carry statement text.
function report(error: unknown): never {
  const e = error as { message?: string; code?: string };
  console.error(
    `error: ${String(e.message ?? error).slice(0, 200)}${e.code ? ` (code ${e.code})` : ""}`,
  );
  process.exit(1);
}
process.on("uncaughtException", report);
process.on("unhandledRejection", report);
