import { boolean, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { id, timestamps } from "../../lib/db/columns";

/**
 * Staff identity (Tech_1.1.1). These four tables are the Better Auth core schema, with
 * UUIDv7 ids and snake_case columns. They are global, not tenant-owned: a person can belong
 * to several organisations. Property names must match Better Auth's field names.
 */
export const users = pgTable(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("sessions_token_uq").on(t.token), index("sessions_user_idx").on(t.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps(),
  },
  (t) => [
    index("accounts_user_idx").on(t.userId),
    uniqueIndex("accounts_provider_account_uq").on(t.providerId, t.accountId),
  ],
);

/** Single-use email verification and reset tokens. Identifiers are stored hashed (Tech_1.1.2). */
export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

/**
 * Customer identity (Tech_4.5.6). A separate realm from staff: its own Better Auth instance, cookie and tables, so a staff
 * credential is never accepted for a customer and the other way round. A customer signs in with Google only. The phone is
 * kept encrypted and unverified, so a returning customer is not asked for it again.
 */
export const customerUsers = pgTable(
  "customer_users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    phoneEncrypted: text("phone_encrypted"),
    ...timestamps(),
  },
  (t) => [uniqueIndex("customer_users_email_uq").on(t.email)],
);

export const customerSessions = pgTable(
  "customer_sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => customerUsers.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("customer_sessions_token_uq").on(t.token),
    index("customer_sessions_user_idx").on(t.userId),
  ],
);

export const customerAccounts = pgTable(
  "customer_accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => customerUsers.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps(),
  },
  (t) => [
    index("customer_accounts_user_idx").on(t.userId),
    uniqueIndex("customer_accounts_provider_account_uq").on(t.providerId, t.accountId),
  ],
);

export const customerVerifications = pgTable(
  "customer_verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps(),
  },
  (t) => [index("customer_verifications_identifier_idx").on(t.identifier)],
);
