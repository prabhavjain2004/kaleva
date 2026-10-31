/**
 * Generates any missing application secrets into .env.local (git-ignored) without ever
 * printing a value. Safe to run repeatedly: existing values are kept.
 */
import { ensureLocalSecret } from "./env";

for (const name of ["AUTH_SECRET", "DATA_ENCRYPTION_KEY", "PAYLINK_SIGNING_SECRET", "QR_PEPPER", "CRON_SECRET"]) {
  ensureLocalSecret(name, 32);
}
console.log("secrets ready");
