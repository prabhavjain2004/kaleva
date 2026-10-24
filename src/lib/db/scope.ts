import { sql } from "drizzle-orm";
import type { DbHandle, Tx } from "./client";
import { getDbHandle } from "./index";
import { isUuid } from "../id";
import { retryIfNeverStarted } from "./retry";

/**
 * The scoped data layer (Tech_1.3.2). Every read or write of tenant data happens inside a
 * transaction on which these settings have been applied with `set_config(..., true)`, so they
 * vanish when it ends. Row-level security policies read them (see rls.ts). A bug in the
 * application layer therefore cannot reach another organisation: the database still says no.
 */
export type Scope = {
  /** The organisation the transaction may see. */
  orgId?: string;
  /** `"*"` for every outlet of the organisation, or the outlet ids the person may reach. */
  branchIds?: "*" | readonly string[];
  /** The signed-in person, used by policies that let people read their own memberships. */
  userId?: string;
  /** Background jobs that sweep across organisations (outbox dispatcher, cleanup). */
  system?: boolean;
  /** SHA-256 of an invitation token, so the accept page can find its invitation. */
  inviteTokenHash?: string;
  /**
   * The lower-case email of a signed-in person whose address is already verified. Lets the server find the invitations
   * sent to that address. Always set by the server from the verified account, never from a request.
   */
  inviteEmail?: string;
  /** SHA-256 of a scanned table QR token. Lets the table entry find the one credential it names (Tech_4.4.1). */
  qrTokenHash?: string;
  /** Public readers cannot write: the transaction is opened read-only. */
  readOnly?: boolean;
};

function assertScope(scope: Scope): void {
  if (scope.orgId !== undefined && !isUuid(scope.orgId))
    throw new Error("Invalid organisation scope");
  if (scope.userId !== undefined && !isUuid(scope.userId)) throw new Error("Invalid user scope");
  if (Array.isArray(scope.branchIds) && scope.branchIds.some((b) => !isUuid(b))) {
    throw new Error("Invalid branch scope");
  }
  if (scope.inviteTokenHash !== undefined && !/^[0-9a-f]{64}$/.test(scope.inviteTokenHash)) {
    throw new Error("Invalid invitation token hash");
  }
  if (scope.qrTokenHash !== undefined && !/^[0-9a-f]{64}$/.test(scope.qrTokenHash)) {
    throw new Error("Invalid QR token hash");
  }
  if (
    scope.inviteEmail !== undefined &&
    (scope.inviteEmail !== scope.inviteEmail.toLowerCase() ||
      !/^[^\s@]{1,64}@[^\s@]{1,255}$/.test(scope.inviteEmail))
  ) {
    throw new Error("Invalid invitation email");
  }
}

export async function withScope<T>(
  scope: Scope,
  fn: (tx: Tx) => Promise<T>,
  handle: DbHandle = getDbHandle(),
): Promise<T> {
  assertScope(scope);
  const branchIds =
    scope.branchIds === "*" ? "*" : scope.branchIds === undefined ? "" : scope.branchIds.join(",");
  return retryIfNeverStarted((markStarted) => handle.db.transaction(
    async (tx) => {
      markStarted();
      await tx.execute(sql`select
        set_config('search_path', ${`"${handle.schema}", pg_catalog`}, true),
        set_config('app.org_id', ${scope.orgId ?? ""}, true),
        set_config('app.branch_ids', ${branchIds}, true),
        set_config('app.user_id', ${scope.userId ?? ""}, true),
        set_config('app.system', ${scope.system ? "on" : ""}, true),
        set_config('app.invite_token_hash', ${scope.inviteTokenHash ?? ""}, true),
        set_config('app.invite_email', ${scope.inviteEmail ?? ""}, true),
        set_config('app.qr_token_hash', ${scope.qrTokenHash ?? ""}, true)`);
      return fn(tx);
    },
    scope.readOnly ? { accessMode: "read only" } : undefined,
  ));
}

/** A transaction for a person with no organisation yet (sign-in, choosing a restaurant). */
export function forUser<T>(
  userId: string,
  fn: (tx: Tx) => Promise<T>,
  handle?: DbHandle,
): Promise<T> {
  return withScope({ userId }, fn, handle);
}

/**
 * Public and customer paths (Tech_1.3.6): the organisation comes from a verified handle or QR
 * token, never from the request body, and the transaction is read-only. Reads go through
 * explicit published-only functions in the public module.
 */
export function forPublicReader<T>(
  orgId: string,
  fn: (tx: Tx) => Promise<T>,
  handle?: DbHandle,
): Promise<T> {
  return withScope({ orgId, branchIds: "*", readOnly: true }, fn, handle);
}

/**
 * Customer ordering: the organisation is set from the verified table token. Writes are allowed
 * but only inside this organisation, and only the narrow order paths call this.
 */
export function forVerifiedTable<T>(
  orgId: string,
  branchId: string,
  fn: (tx: Tx) => Promise<T>,
  handle?: DbHandle,
): Promise<T> {
  return withScope({ orgId, branchIds: [branchId] }, fn, handle);
}

/** Background jobs only. Never import this from a request path (enforced by lint). */
export function forSystem<T>(fn: (tx: Tx) => Promise<T>, handle?: DbHandle): Promise<T> {
  return withScope({ system: true }, fn, handle);
}

/**
 * Narrows an already-open transaction to an organisation. Only for flows that prove their
 * authority some other way first, such as an emailed invitation token (the accept page).
 */
export async function adoptOrganization(tx: Tx, orgId: string): Promise<void> {
  if (!isUuid(orgId)) throw new Error("Invalid organisation scope");
  await tx.execute(
    sql`select set_config('app.org_id', ${orgId}, true), set_config('app.branch_ids', '*', true)`,
  );
}

/**
 * The platform data path (Tech_1.6.3). Runs inside a transaction that switches to the
 * `kaleva_platform` role with SET LOCAL ROLE, so the privileges and row-level security policies of
 * that role apply and nothing else does. The runtime role can switch to it but does not inherit it.
 * Only the platform module calls this, and always after checking a live support access grant
 * (or, for the directory and platform-owned tables, a verified Super Admin session).
 */
export async function withPlatformRole<T>(
  scope: { orgId?: string; readOnly?: boolean },
  fn: (tx: Tx) => Promise<T>,
  handle: DbHandle = getDbHandle(),
): Promise<T> {
  if (scope.orgId !== undefined && !isUuid(scope.orgId))
    throw new Error("Invalid organisation scope");
  return retryIfNeverStarted((markStarted) =>
    handle.db.transaction(
      async (tx) => {
        markStarted();
        await tx.execute(sql`select
          set_config('search_path', ${`"${handle.schema}", pg_catalog`}, true),
          set_config('app.org_id', ${scope.orgId ?? ""}, true)`);
        await tx.execute(sql.raw("set local role kaleva_platform"));
        return fn(tx);
      },
      scope.readOnly ? { accessMode: "read only" } : undefined,
    ),
  );
}
