/**
 * Connection string handling (Tech_0.2.3). Kept free of any environment access so it
 * can be tested and reused by scripts. Nothing here ever logs a connection string.
 *
 * Neon exposes a pooled host (`-pooler` in the host name) for the running app and a
 * direct host for migrations. Three roles are used:
 *   - the project role in NEON_DB: bootstrap only (create roles and schemas)
 *   - kaleva_owner: runs migrations and owns the tables
 *   - kaleva_app: the runtime role. It owns nothing and has no BYPASSRLS.
 */

export const OWNER_ROLE = "kaleva_owner";
export const APP_ROLE = "kaleva_app";
export const PLATFORM_ROLE = "kaleva_platform";
export const DEFAULT_SCHEMA = "kaleva";

export type DbEnvInput = {
  /** Pooled connection string of the project role. Used for bootstrap only. */
  NEON_DB?: string | undefined;
  /** Optional explicit runtime URL (kaleva_app, pooled). */
  DATABASE_URL?: string | undefined;
  /** Optional explicit migration URL (kaleva_owner, direct). */
  DATABASE_URL_UNPOOLED?: string | undefined;
  KALEVA_APP_PASSWORD?: string | undefined;
  KALEVA_OWNER_PASSWORD?: string | undefined;
};

export type DbUrls = {
  /** kaleva_app over the pooled host: the running app. */
  app: string;
  /** kaleva_app over the direct host: tests and scripts that need session state. */
  appDirect: string;
  /** kaleva_owner over the direct host: migrations. */
  owner: string;
  /** Project role over the direct host: bootstrap and test-schema cleanup. Undefined when not configured. */
  admin: string | undefined;
};

export function toDirectHost(url: string): string {
  const u = new URL(url);
  u.hostname = u.hostname.replace("-pooler", "");
  return u.toString();
}

export function toPooledHost(url: string): string {
  const u = new URL(url);
  if (!u.hostname.includes("-pooler")) {
    u.hostname = u.hostname.replace(/^([^.]+)/, "$1-pooler");
  }
  return u.toString();
}

export function withCredentials(url: string, user: string, password: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  return u.toString();
}

export function deriveDbUrls(
  input: DbEnvInput | Readonly<Record<string, string | undefined>>,
): DbUrls {
  const env = input as DbEnvInput;
  const base = env.NEON_DB ?? env.DATABASE_URL ?? env.DATABASE_URL_UNPOOLED;
  if (!base) {
    throw new Error("No database is configured. Set NEON_DB, or DATABASE_URL for the app role.");
  }
  const appPassword = env.KALEVA_APP_PASSWORD;
  const ownerPassword = env.KALEVA_OWNER_PASSWORD;

  const app =
    env.DATABASE_URL ??
    (appPassword ? withCredentials(toPooledHost(base), APP_ROLE, appPassword) : undefined);
  const appDirect = app ? toDirectHost(app) : undefined;
  const owner =
    env.DATABASE_URL_UNPOOLED ??
    (ownerPassword ? withCredentials(toDirectHost(base), OWNER_ROLE, ownerPassword) : undefined);
  if (!app || !appDirect || !owner) {
    throw new Error(
      "Database role passwords are missing. Run `pnpm db:setup` to create the roles and store their passwords in .env.local.",
    );
  }
  return {
    app,
    appDirect,
    owner,
    admin: env.NEON_DB ? toDirectHost(env.NEON_DB) : undefined,
  };
}

/** Postgres identifiers used for schemas are restricted so they can be safely quoted. */
export function assertSafeIdentifier(name: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) {
    throw new Error(`Unsafe schema or role name: ${name}`);
  }
  return name;
}

export function quoteIdent(name: string): string {
  return `"${assertSafeIdentifier(name)}"`;
}

export function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}
