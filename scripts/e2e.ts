/**
 * Runs the Playwright journeys against a production build, with the app pointed at its own
 * uniquely named schema on the Neon development database (HLD_0.4.4). The schema is created,
 * migrated, used, and dropped by this script. Nothing else in the database is touched.
 *
 *   pnpm e2e                 build must exist (pnpm build); runs all journeys
 *   pnpm e2e -- --grep x     extra arguments go to Playwright
 *   pnpm e2e --main          verify against the MAIN application schema instead (final verification);
 *                            creates only clearly marked test tenants and removes only those rows
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { overrideDbHandle } from "../src/lib/db";
import { createPlatformAdmin } from "../src/modules/platform";
import { deriveDbUrls } from "../src/lib/db/urls";
import { createTestDb } from "../tests/support/test-db";
import { randomBytes } from "node:crypto";
import "./env";

const args = process.argv.slice(2);
const useMain = args.includes("--main");
const passthrough = args.filter((a) => a !== "--main" && a !== "--");
const port = process.env.E2E_PORT ?? "3100";

const emailDir = mkdtempSync(join(tmpdir(), "kaleva-e2e-mail-"));
const platformPassword = `pw-${randomBytes(9).toString("hex")}-Aa1`;
const urls = deriveDbUrls(process.env);

const env: NodeJS.ProcessEnv = {
  ...process.env,
  APP_URL: `http://localhost:${port}`,
  NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
  E2E_PORT: port,
  EMAIL_DIR: emailDir,
  // Journeys read their links from the folder above, and must never send real mail even if .env holds mail credentials.
  SMTP_USER: "",
  SMTP_PASS: "",
  RESEND_API_KEY: "",
  E2E_EMAIL_DIR: emailDir,
  ENABLE_DEV_UI: "1",
  E2E_PLATFORM_PASSWORD: platformPassword,
};

let drop: (() => Promise<void>) | undefined;
if (!useMain) {
  const t = await createTestDb();
  drop = t.drop;
  overrideDbHandle(t.app);
  env.DB_SCHEMA = t.schema;
  // Direct connection: the schema is pinned per connection, which the pooled host cannot guarantee.
  env.DATABASE_URL = urls.appDirect;
}
const platformEmail = `platform-${randomBytes(4).toString("hex")}@example.test`;
const admin = await createPlatformAdmin({ email: platformEmail, name: "E2E Super Admin", password: platformPassword });
env.E2E_PLATFORM_EMAIL = platformEmail;
env.E2E_PLATFORM_TOTP_SECRET = admin.totpSecret;
if (!useMain) overrideDbHandle(undefined);

const code = await new Promise<number>((resolve) => {
  const child = spawn(process.execPath, [join("node_modules", "@playwright/test", "cli.js"), "test", ...passthrough], {
    stdio: "inherit",
    env,
  });
  child.on("exit", (c) => resolve(c ?? 1));
});

try {
  if (drop) await drop();
} finally {
  rmSync(emailDir, { recursive: true, force: true });
}
process.exit(code);
