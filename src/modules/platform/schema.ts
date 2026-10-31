import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, organizationId, timestamps } from "../../lib/db/columns";
import { currentOrg, kalevaApp, kalevaPlatform } from "../../lib/db/rls";
import { organizations } from "../tenancy/schema";

/**
 * Platform realm (Tech_1.6.1, HLD_1.1.1): Super Admins have their own accounts, sessions and
 * cookies, separate from restaurant staff. Nothing here is tenant data.
 */
export const platformAdmins = pgTable(
  "platform_admins",
  {
    id: id(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    /** scrypt hash in the form `scrypt$N$r$p$salt$hash`. */
    passwordHash: text("password_hash").notNull(),
    /** TOTP secret, encrypted with DATA_ENCRYPTION_KEY. Two-factor is mandatory. */
    totpSecretEnc: text("totp_secret_enc").notNull(),
    /** Last accepted TOTP time step, so a code cannot be used twice. */
    totpLastStep: integer("totp_last_step").notNull().default(0),
    status: text("status").notNull().default("active"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("platform_admins_email_uq").on(t.email),
    check("platform_admins_status_chk", sql`${t.status} in ('active', 'disabled')`),
  ],
);

export const platformSessions = pgTable(
  "platform_sessions",
  {
    id: id(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "cascade" }),
    /** SHA-256 of the cookie token. */
    tokenHash: text("token_hash").notNull(),
    /** A session exists in two steps: password first, then the one-time code. */
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("platform_sessions_token_uq").on(t.tokenHash),
    index("platform_sessions_admin_idx").on(t.adminId),
  ],
);

/**
 * A time-limited, read-only grant to look at one organisation's private data (Tech_1.6.2).
 * Created with a written reason; every use is audited and the Owner is emailed.
 */
export const supportAccessGrants = pgTable(
  "support_access_grants",
  {
    id: id(),
    adminId: uuid("admin_id")
      .notNull()
      .references(() => platformAdmins.id, { onDelete: "restrict" }),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    scope: text("scope").notNull().default("read"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ownerNotifiedAt: timestamp("owner_notified_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("support_grants_org_idx").on(t.organizationId, t.expiresAt),
    check("support_grants_scope_chk", sql`${t.scope} = 'read'`),
    check("support_grants_reason_chk", sql`length(btrim(${t.reason})) >= 10`),
    // Restaurant Admins can see who looked at their data, never change it.
    pgPolicy("support_grants_tenant_read", {
      for: "select",
      to: kalevaApp,
      using: sql`organization_id = ${currentOrg}`,
    }),
    pgPolicy("support_grants_platform", {
      for: "all",
      to: kalevaPlatform,
      using: sql`true`,
      withCheck: sql`true`,
    }),
  ],
);

/**
 * System configuration a Super Admin changes at runtime and the whole app follows, for example which AI provider reads
 * menu pictures. Global, not tenant data. The runtime role may read it and never write it; only the platform role does.
 * Holds choices, never secrets: API keys stay in the environment.
 */
export const platformSettings = pgTable(
  "platform_settings",
  {
    id: id(),
    key: text("key").notNull(),
    value: text("value").notNull(),
    /** The Super Admin who last changed it. */
    updatedBy: uuid("updated_by").references(() => platformAdmins.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [uniqueIndex("platform_settings_key_uq").on(t.key)],
);
