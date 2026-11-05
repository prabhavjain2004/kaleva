import { z } from "zod";

/**
 * Environment validation (Tech_0.5.1). Server and client schemas are split. The build
 * fails when a required variable is missing or malformed. Third-party services are all
 * optional: when a key is absent a local stand-in is used (see src/lib/providers).
 *
 * Real values live in `.env` / `.env.local` locally and in Vercel and GitHub secrets
 * elsewhere. Nothing in this file prints a value.
 */

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v : undefined));

const serverSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    APP_URL: z.url().default("http://localhost:3000"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),

    // Database (Tech_0.2.3). NEON_DB is the project's pooled connection string.
    NEON_DB: optionalString,
    DATABASE_URL: optionalString,
    DATABASE_URL_UNPOOLED: optionalString,
    KALEVA_APP_PASSWORD: optionalString,
    KALEVA_OWNER_PASSWORD: optionalString,
    DB_SCHEMA: z
      .string()
      .regex(/^[a-z_][a-z0-9_]{0,62}$/)
      .default("kaleva"),

    // Secrets generated locally into .env.local (phase 1 onwards)
    AUTH_SECRET: optionalString,
    DATA_ENCRYPTION_KEY: optionalString,
    /** Signs the pay links guests open to pay online. Its own secret, so it is not the data-encryption key (issue #61). */
    PAYLINK_SIGNING_SECRET: optionalString,
    QR_PEPPER: optionalString,

    /** "Continue with Google" for staff. Both set turns it on; both absent hides the button. */
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,

    // Optional third-party services. Absent means the local stand-in is used.
    RESEND_API_KEY: optionalString,
    EMAIL_FROM: optionalString,
    /** SMTP (for example Gmail with an app password). Used when SMTP_USER and SMTP_PASS are both set. */
    SMTP_HOST: optionalString,
    SMTP_PORT: z.coerce
      .number()
      .int()
      .min(1)
      .max(65535)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    SMTP_USER: optionalString,
    SMTP_PASS: optionalString,
    /** Folder the local email stand-in writes to. Defaults to .dev-emails. */
    EMAIL_DIR: optionalString,
    UPSTASH_REDIS_REST_URL: optionalString,
    UPSTASH_REDIS_REST_TOKEN: optionalString,
    ABLY_API_KEY: optionalString,
    INNGEST_EVENT_KEY: optionalString,
    INNGEST_SIGNING_KEY: optionalString,
    BLOB_READ_WRITE_TOKEN: optionalString,
    /**
     * S3-compatible file storage, for example a public Neon bucket. The endpoint, key pair and bucket together turn it on.
     * The AWS_* names are the standard ones the storage provider hands out. S3_PUBLIC_URL_BASE is optional and replaces
     * `{endpoint}/{bucket}` at the start of picture addresses (for example a CDN in front of the bucket).
     */
    AWS_ENDPOINT_URL_S3: optionalString,
    AWS_ACCESS_KEY_ID: optionalString,
    AWS_SECRET_ACCESS_KEY: optionalString,
    AWS_REGION: optionalString,
    S3_BUCKET: optionalString,
    S3_PUBLIC_URL_BASE: optionalString,
    /**
     * A second bucket that is NOT public, for exports and expense receipts. It uses the same endpoint and key pair as
     * the picture bucket. Without it, local development keeps these files in PRIVATE_MEDIA_DIR and a deployment keeps
     * exports in the database and cannot attach receipts.
     */
    S3_PRIVATE_BUCKET: optionalString,
    /** Folder the local private store writes to. Defaults to .data/private. */
    PRIVATE_MEDIA_DIR: optionalString,
    /** Reads menu pictures and PDFs (Tech_3.5.4). Absent means the screen says it is not switched on. */
    OPENROUTER_API_KEY: optionalString,
    /** Reads menu pictures through Google Gemini. A Super Admin picks the provider on the platform console (System config). */
    GEMINI_API_KEY: optionalString,
    /** Comma-separated Gemini model names, tried in order. Absent uses gemini-flash-latest, then gemini-flash-lite-latest. */
    GEMINI_MODEL: optionalString,
    /** Comma-separated model names, tried in order. Absent uses the built-in list of free vision models. */
    OPENROUTER_MODEL: optionalString,
    /** Folder the local file store writes to when no Blob token is set. Defaults to .data/media. */
    MEDIA_DIR: optionalString,
    SENTRY_DSN: optionalString,
    SENTRY_AUTH_TOKEN: optionalString,
    RAZORPAY_KEY_ID: optionalString,
    RAZORPAY_KEY_SECRET: optionalString,
    PHONE_VERIFIER: z.enum(["none", "dev"]).default("none"),
    /**
     * Subscription billing provider. "generic" is the sandbox and the tests. "razorpay" takes real payments and needs
     * RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and BILLING_WEBHOOK_SECRET. It is chosen by name only, never from the keys alone.
     */
    BILLING_PROVIDER: z.enum(["generic", "razorpay"]).default("generic"),
    /** Shared secret that signs subscription billing webhooks. Without it the webhook route answers 503. */
    BILLING_WEBHOOK_SECRET: optionalString,
    /** Shared secret that signs online customer payment webhooks. Without it the route answers 503. */
    PAYMENT_WEBHOOK_SECRET: optionalString,
    /** Seller details printed on Kaleva's own invoices. Unreviewed by an accountant until H.6. */
    SERVICE_INVOICE_SELLER_NAME: optionalString,
    SERVICE_INVOICE_SELLER_GSTIN: optionalString,
    CRON_SECRET: optionalString,
  })
  .superRefine((env, ctx) => {
    if (!env.DATABASE_URL && !env.NEON_DB) {
      ctx.addIssue({
        code: "custom",
        path: ["NEON_DB"],
        message: "Set NEON_DB (the Neon connection string) or DATABASE_URL.",
      });
    }
    if (!env.DATABASE_URL && env.NEON_DB && !env.KALEVA_APP_PASSWORD) {
      ctx.addIssue({
        code: "custom",
        path: ["KALEVA_APP_PASSWORD"],
        message:
          "Missing. Run `pnpm db:setup` to create the database roles and store their passwords in .env.local.",
      });
    }
    if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASS)) {
      ctx.addIssue({
        code: "custom",
        path: [env.SMTP_USER ? "SMTP_PASS" : "SMTP_USER"],
        message: "Set both SMTP_USER and SMTP_PASS, or neither.",
      });
    }
    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: [env.GOOGLE_CLIENT_ID ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID"],
        message: "Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.",
      });
    }
    if (env.NODE_ENV === "production" && env.PHONE_VERIFIER === "dev") {
      ctx.addIssue({
        code: "custom",
        path: ["PHONE_VERIFIER"],
        message: "The dev phone verifier must never run in production.",
      });
    }
  });

const clientSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_ENVIRONMENT: z.enum(["development", "preview", "production"]).default("development"),
  NEXT_PUBLIC_SENTRY_DSN: optionalString,
});

export type ServerEnv = z.infer<typeof serverSchema>;
export type ClientEnv = z.infer<typeof clientSchema>;

function format(error: z.ZodError): string {
  return error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
}

let cachedServer: ServerEnv | undefined;

/** Validated server environment. Throws a readable error naming the variables (never values). */
export function serverEnv(): ServerEnv {
  if (cachedServer) return cachedServer;
  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid server environment:\n${format(parsed.error)}`);
  }
  cachedServer = parsed.data;
  return cachedServer;
}

export function clientEnv(): ClientEnv {
  // Next.js inlines NEXT_PUBLIC_* only when they are read by name.
  const parsed = clientSchema.safeParse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_ENVIRONMENT: process.env.NEXT_PUBLIC_ENVIRONMENT,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
  });
  if (!parsed.success) {
    throw new Error(`Invalid client environment:\n${format(parsed.error)}`);
  }
  return parsed.data;
}

/** Used by next.config.ts so a build with a missing variable fails early. */
export function assertEnvironment(): void {
  if (process.env.SKIP_ENV_VALIDATION === "1") return;
  serverEnv();
  clientEnv();
}

/** Test helper: forget the cached environment. */
export function resetEnvCache(): void {
  cachedServer = undefined;
}
