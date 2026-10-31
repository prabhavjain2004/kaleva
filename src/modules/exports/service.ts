import { and, asc, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { strToU8, zipSync } from "fflate";
import { forSystem, withScope } from "@/lib/db/scope";
import { serverEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { logger } from "@/lib/observability/logger";
import { emitEvent } from "@/lib/outbox";
import { signValue, verifyValue } from "@/lib/signed";
import { getPrivateFileStore, privateKey } from "@/lib/storage";
import { uuidv7 } from "@/lib/id";
import { formatInZone } from "@/lib/time";
import { can, forTenant, loadTenantContext, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { exportJobs, type ExportKind } from "./schema";

/**
 * Large exports (Tech_7.4.2, Tech_8.6.2). A request becomes a queued job. A job builds the file
 * with the permissions the requester has when it runs, stores it for 24 hours, and an email event
 * carries a signed link. The link alone is not enough: the person must also be signed in to the
 * restaurant, and only the requester (or an Admin) may download. The finished file waits in the private file
 * store (never a public address), or in the database on a deployment that has no private store.
 */
export const EXPORT_LINK_TTL_MS = 24 * 60 * 60 * 1000;
/** Files larger than this are refused instead of stored (braindump A61). */
export const EXPORT_MAX_BYTES = 25 * 1024 * 1024;
/**
 * How many exports one restaurant can have waiting or being built at once. A person who asks again while earlier
 * ones are still being prepared is told to wait, so a restaurant cannot fill the queue.
 */
export const EXPORT_MAX_ACTIVE = 3;
/** A report with more rows than this is built by a job instead of streamed in the request (Tech_7.4.1). */
export const REPORT_EXPORT_ROW_LIMIT = 5000;
const DOWNLOAD_PURPOSE = "export-download";

export type BuiltExport = { fileName: string; contentType: string; bytes: Buffer };
export type ExportBuilder = (
  ctx: TenantContext,
  params: Record<string, unknown>,
) => Promise<BuiltExport>;

const builders = new Map<ExportKind, ExportBuilder>();

/** Modules register how to build their export kind. Called at the start of the job route. */
export function registerExportBuilder(kind: ExportKind, builder: ExportBuilder): void {
  builders.set(kind, builder);
}

export function zipFiles(files: Record<string, string>): Buffer {
  const entries: Record<string, Uint8Array> = {};
  for (const [name, text] of Object.entries(files)) entries[name] = strToU8(text);
  return Buffer.from(zipSync(entries, { level: 6 }));
}

function secret(): string {
  const value = serverEnv().DATA_ENCRYPTION_KEY;
  if (!value || value.length < 32) throw new Error("DATA_ENCRYPTION_KEY is missing or too short.");
  return value;
}

/** The signed token in the emailed link. Exported so tests can build the link the job emails. */
export function issueExportDownloadToken(exportId: string, organizationId: string): string {
  return signValue({ e: exportId, o: organizationId }, secret(), DOWNLOAD_PURPOSE, EXPORT_LINK_TTL_MS);
}

export type ExportRequest = {
  kind: ExportKind;
  params?: Record<string, unknown>;
  /** What the email calls the file, for example "Your sales report". */
  what: string;
};

/** Queues a large export. The permission needed depends on what is exported. */
export const enqueueExport = defineService(
  "exports.enqueueExport",
  async (ctx: TenantContext, request: ExportRequest): Promise<{ exportId: string }> => {
    if (request.kind === "tenant_data") {
      if (ctx.kind !== "admin") {
        throw AppError.forbidden("Only a restaurant Admin can export all the data.");
      }
    } else {
      const branchId = typeof request.params?.branchId === "string" ? request.params.branchId : undefined;
      if (!can(ctx, "reports.export", { branchId })) {
        throw AppError.forbidden("You do not have permission to export report data.");
      }
    }
    return forTenant(ctx, async (tx) => {
      // One request at a time per restaurant checks the count, so two at once cannot both slip under the limit.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"export-queue:" + ctx.orgId}))`);
      const [active] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(exportJobs)
        .where(
          or(
            eq(exportJobs.status, "queued"),
            // A job that crashed halfway stays "running"; it stops counting after a while.
            and(eq(exportJobs.status, "running"), gt(exportJobs.updatedAt, new Date(Date.now() - 15 * 60_000))),
          ),
        );
      if ((active?.n ?? 0) >= EXPORT_MAX_ACTIVE) {
        throw AppError.rule(
          "Your earlier exports are still being prepared. Wait for them to finish, then ask again.",
        );
      }
      const [row] = await tx
        .insert(exportJobs)
        .values({
          organizationId: ctx.orgId,
          requestedByUserId: ctx.userId,
          kind: request.kind,
          params: { ...(request.params ?? {}), what: request.what },
        })
        .returning({ id: exportJobs.id });
      if (!row) throw new Error("Export insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: request.kind === "tenant_data" ? "tenant.data_export_requested" : "export.requested",
        entity: { type: "export_job", id: row.id },
        after: { kind: request.kind },
        requestId: ctx.requestId ?? null,
      });
      return { exportId: row.id };
    });
  },
);

export type ExportView = {
  id: string;
  kind: ExportKind;
  what: string;
  status: string;
  sizeBytes: number | null;
  expiresAt: Date | null;
  createdAt: Date;
};

/** The person's own recent exports, newest first. Admins see everyone's. */
export const listExports = defineService(
  "exports.listExports",
  async (ctx: TenantContext): Promise<ExportView[]> => {
    return forTenant(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(exportJobs)
        .where(ctx.kind === "admin" ? undefined : eq(exportJobs.requestedByUserId, ctx.userId))
        .orderBy(desc(exportJobs.createdAt))
        .limit(10);
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind as ExportKind,
        what: typeof r.params.what === "string" ? r.params.what : "Export",
        status: r.status,
        sizeBytes: r.sizeBytes,
        expiresAt: r.expiresAt,
        createdAt: r.createdAt,
      }));
    });
  },
);

/* ---------- The job ---------- */

export type ExportRunResult = { claimed: number; ready: number; failed: number; expired: number };

/** Builds queued exports and clears expired ones. Safe to run at the same time as itself. */
export const runExportJobs = defineService(
  "exports.runExportJobs",
  async (options: { limit?: number; now?: Date } = {}): Promise<ExportRunResult> => {
    const now = options.now ?? new Date();
    const limit = Math.min(Math.max(options.limit ?? 5, 1), 20);
    const result: ExportRunResult = { claimed: 0, ready: 0, failed: 0, expired: 0 };

    const claimed = await forSystem(async (tx) => {
      const due = await tx
        .select()
        .from(exportJobs)
        .where(eq(exportJobs.status, "queued"))
        .orderBy(asc(exportJobs.createdAt))
        .limit(limit)
        .for("update", { skipLocked: true });
      if (due.length > 0) {
        await tx
          .update(exportJobs)
          .set({ status: "running", updatedAt: now })
          .where(inArray(exportJobs.id, due.map((d) => d.id)));
      }
      return due;
    });
    result.claimed = claimed.length;

    for (const job of claimed) {
      const scope = { orgId: job.organizationId, branchIds: "*" as const, system: true };
      try {
        const ctx = await loadTenantContext({ userId: job.requestedByUserId, orgId: job.organizationId });
        if (!ctx) throw new Error("The person who asked is no longer part of this restaurant.");
        const builder = builders.get(job.kind as ExportKind);
        if (!builder) throw new Error(`No builder is registered for ${job.kind}`);
        const built = await builder(ctx, job.params);
        if (built.bytes.length > EXPORT_MAX_BYTES) {
          throw new Error("The file is too large to prepare. Narrow the dates or the outlet and try again.");
        }
        const expiresAt = new Date(now.getTime() + EXPORT_LINK_TTL_MS);
        const token = issueExportDownloadToken(job.id, job.organizationId);
        // With a private store the file goes there and the row keeps only its key. Without one it stays in the row.
        const store = getPrivateFileStore();
        const storageKey = store
          ? privateKey(job.organizationId, "exports", uuidv7(), built.contentType)
          : null;
        if (store && storageKey) await store.put(storageKey, built.bytes, built.contentType);
        try {
          await withScope(scope, async (tx) => {
            await tx
              .update(exportJobs)
              .set({
                status: "ready",
                fileName: built.fileName,
                contentType: built.contentType,
                sizeBytes: built.bytes.length,
                storageKey,
                content: storageKey ? null : built.bytes,
                expiresAt,
                readyAt: now,
                error: null,
                updatedAt: now,
              })
              .where(eq(exportJobs.id, job.id));
            await emitEvent(tx, {
              organizationId: job.organizationId,
              type: "export.ready",
              aggregateType: "export_job",
              aggregateId: job.id,
              payload: {
                exportId: job.id,
                exportToken: token,
                requestedByUserId: job.requestedByUserId,
                what: typeof job.params.what === "string" ? job.params.what : "Your export",
                expiresAt: formatInZone(expiresAt, "Asia/Kolkata"),
              },
              dedupeKey: `export-ready:${job.id}`,
            });
          });
        } catch (error) {
          // The row did not save, so nothing will ever point at the file: take it back out.
          if (store && storageKey) await store.remove(storageKey).catch(() => undefined);
          throw error;
        }
        result.ready += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 300) : "Export failed";
        logger.error("export job failed", { exportId: job.id, error: message });
        await forSystem((tx) =>
          tx
            .update(exportJobs)
            .set({ status: "failed", error: message, updatedAt: now })
            .where(eq(exportJobs.id, job.id)),
        );
        result.failed += 1;
      }
    }

    // Expired files are deleted from the store first. If a delete fails the row stays "ready" and the next run
    // tries again, so a file is never left behind with nothing pointing at it.
    const lapsed = await forSystem((tx) =>
      tx
        .select({ id: exportJobs.id, storageKey: exportJobs.storageKey })
        .from(exportJobs)
        .where(and(eq(exportJobs.status, "ready"), lt(exportJobs.expiresAt, now)))
        .limit(500),
    );
    const clearable: string[] = [];
    for (const job of lapsed) {
      if (job.storageKey) {
        const store = getPrivateFileStore();
        try {
          if (!store) throw new Error("no private store to remove the file from");
          await store.remove(job.storageKey);
        } catch (error) {
          logger.warn("could not remove an expired export file", {
            exportId: job.id,
            error: error instanceof Error ? error.message : String(error),
          });
          continue;
        }
      }
      clearable.push(job.id);
    }
    if (clearable.length > 0) {
      await forSystem((tx) =>
        tx
          .update(exportJobs)
          .set({ status: "expired", content: null, storageKey: null, updatedAt: now })
          .where(inArray(exportJobs.id, clearable)),
      );
    }
    result.expired = clearable.length;
    return result;
  },
  { tenantScoped: false },
);

/* ---------- Download ---------- */

export const getExportDownload = defineService(
  "exports.getExportDownload",
  async (ctx: TenantContext, token: string): Promise<BuiltExport> => {
    const parsed = verifyValue<{ e: string; o: string }>(token, secret(), DOWNLOAD_PURPOSE);
    // The same message for a bad link, another restaurant's link and an expired file.
    const gone = AppError.notFound("This download link has expired or is not valid.");
    if (!parsed || parsed.o !== ctx.orgId) throw gone;

    return forTenant(ctx, async (tx) => {
      const [job] = await tx.select().from(exportJobs).where(eq(exportJobs.id, parsed.e)).limit(1);
      if (!job || job.status !== "ready" || !job.fileName || (!job.content && !job.storageKey)) throw gone;
      if (job.expiresAt && job.expiresAt <= new Date()) throw gone;
      if (job.requestedByUserId !== ctx.userId && ctx.kind !== "admin") {
        throw AppError.forbidden("Only the person who asked for this file can download it.");
      }
      let bytes: Buffer | null = job.content;
      if (!bytes && job.storageKey) {
        bytes = (await getPrivateFileStore()?.get(job.storageKey)) ?? null;
      }
      if (!bytes) throw gone;
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "export.downloaded",
        entity: { type: "export_job", id: job.id },
        after: { kind: job.kind, sizeBytes: job.sizeBytes },
        requestId: ctx.requestId ?? null,
      });
      return {
        fileName: job.fileName,
        contentType: job.contentType ?? "application/octet-stream",
        bytes,
      };
    });
  },
);
