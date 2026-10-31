import { config } from "dotenv";

// Tests read the same two files as the app: .env (owner supplied) and .env.local (generated secrets).
config({ path: [".env.local", ".env"], quiet: true });
process.env.LOG_LEVEL ??= "silent";
// Webhook secrets and the sandbox switch for the tests of billing, dunning and online payments.
// Test-only values; the real ones live in Vercel and are never in the repository.
process.env.BILLING_WEBHOOK_SECRET ??= "test-billing-webhook-secret-0123456789abcdef";
process.env.PAYMENT_WEBHOOK_SECRET ??= "test-payment-webhook-secret-0123456789abcdef";
process.env.PAYLINK_SIGNING_SECRET ??= "test-paylink-signing-secret-0123456789abcdef";
process.env.ENABLE_DEV_UI ??= "1";
