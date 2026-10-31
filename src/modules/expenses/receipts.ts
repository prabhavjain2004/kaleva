import { and, eq, isNotNull, lt, notInArray } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { isUuid, uuidv7 } from "@/lib/id";
import { logger } from "@/lib/observability/logger";
import { getPrivateFileStore, privateKey } from "@/lib/storage";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { processImage } from "@/modules/media";
import { privateFiles } from "@/modules/media/schema";
import { assertBranchVisible } from "@/modules/tenancy";
import { expenseEntries } from "./schema";

/**
 * Pictures of receipts on expenses (braindump A63). A receipt is private, so it goes to the private file store and
 * is only read back through `getExpenseReceipt`, which checks who is asking. The picture is decoded and written
 * again as WebP like every upload, which also drops the location a phone camera records.
 */
export const UNUSED_RECEIPT_DAYS = 7;
const NOT_AVAILABLE = "That receipt is not available.";

export type ReceiptUpload = { id: string };

/** Stores a receipt picture for an expense that is about to be saved. The expense form attaches it by id. */
export const uploadReceipt = defineService(
  "expenses.uploadReceipt",
  async (ctx: TenantContext, branchId: string, bytes: Buffer): Promise<ReceiptUpload> => {
    if (!can(ctx, "expenses.manage", { branchId })) {
      throw AppError.forbidden("You do not have permission to record expenses.");
    }
    const store = getPrivateFileStore();
    if (!store) {
      throw AppError.rule("Receipt pictures are not switched on for this restaurant yet.");
    }
    const image = await processImage(bytes);
    const fileId = uuidv7();
    const key = privateKey(ctx.orgId, "receipts", fileId, image.contentType);
    await forTenant(ctx, (tx) => assertBranchVisible(tx, branchId));
    await store.put(key, image.data, image.contentType);
    try {
      await forTenant(ctx, (tx) =>
        tx.insert(privateFiles).values({
          id: fileId,
          organizationId: ctx.orgId,
          key,
          contentType: image.contentType,
          bytes: image.bytes,
          purpose: "receipt",
          createdBy: ctx.userId,
        }),
      );
    } catch (error) {
      await store.remove(key).catch(() => undefined);
      throw error;
    }
    return { id: fileId };
  },
);

/**
 * Checks that a receipt id is this person's own, unused upload, inside the transaction that saves the expense.
 * Throws a field error otherwise, so a form cannot point at someone else's file.
 */
export async function claimReceipt(
  tx: Tx,
  ctx: TenantContext,
  receiptId: string | null | undefined,
): Promise<string | null> {
  if (!receiptId) return null;
  const bad = () => AppError.validation(NOT_AVAILABLE, { receipt: [NOT_AVAILABLE] });
  if (!isUuid(receiptId)) throw bad();
  const [file] = await tx
    .select({ id: privateFiles.id, createdBy: privateFiles.createdBy })
    .from(privateFiles)
    .where(and(eq(privateFiles.id, receiptId), eq(privateFiles.purpose, "receipt")))
    .limit(1);
  if (!file || file.createdBy !== ctx.userId) throw bad();
  const [used] = await tx
    .select({ id: expenseEntries.id })
    .from(expenseEntries)
    .where(eq(expenseEntries.receiptAssetId, receiptId))
    .limit(1);
  if (used) throw bad();
  return receiptId;
}

export type ExpenseReceiptFile = { bytes: Buffer; contentType: string };

/** The receipt picture of one expense, for a person who may see that outlet's expenses. */
export const getExpenseReceipt = defineService(
  "expenses.getExpenseReceipt",
  async (ctx: TenantContext, expenseId: string): Promise<ExpenseReceiptFile> => {
    const gone = AppError.notFound(NOT_AVAILABLE);
    if (!isUuid(expenseId)) throw gone;
    return forTenant(ctx, async (tx) => {
      const [expense] = await tx
        .select({ branchId: expenseEntries.branchId, receiptId: expenseEntries.receiptAssetId })
        .from(expenseEntries)
        .where(eq(expenseEntries.id, expenseId))
        .limit(1);
      if (!expense?.receiptId || !can(ctx, "expenses.view", { branchId: expense.branchId })) {
        throw gone;
      }
      const [file] = await tx
        .select()
        .from(privateFiles)
        .where(eq(privateFiles.id, expense.receiptId))
        .limit(1);
      if (!file) throw gone;
      const bytes = (await getPrivateFileStore()?.get(file.key)) ?? null;
      if (!bytes) throw gone;
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: expense.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "expense.receipt_viewed",
        entity: { type: "expense", id: expenseId },
        requestId: ctx.requestId ?? null,
      });
      return { bytes, contentType: file.contentType };
    });
  },
);

/**
 * Deletes receipt pictures that were uploaded more than a week ago and never attached to an expense (someone chose a
 * photo and left the form). Runs across restaurants, so it uses the system scope. The file goes first, then the row:
 * if a file cannot be removed its row stays and the next run tries again.
 */
export async function cleanupUnusedReceipts(
  now: Date = new Date(),
  days: number = UNUSED_RECEIPT_DAYS,
): Promise<{ checked: number; deleted: number }> {
  const cutoff = new Date(now.getTime() - days * 24 * 3_600_000);
  const store = getPrivateFileStore();
  const attached = (tx: Tx) =>
    tx
      .select({ id: expenseEntries.receiptAssetId })
      .from(expenseEntries)
      .where(isNotNull(expenseEntries.receiptAssetId));
  const candidates = await withScope({ system: true }, (tx) =>
    tx
      .select({ id: privateFiles.id, key: privateFiles.key })
      .from(privateFiles)
      .where(
        and(
          eq(privateFiles.purpose, "receipt"),
          lt(privateFiles.createdAt, cutoff),
          notInArray(privateFiles.id, attached(tx)),
        ),
      )
      .limit(500),
  );
  let deleted = 0;
  for (const file of candidates) {
    try {
      // Checked again with the delete: an expense may have claimed it a moment ago.
      const rows = await withScope({ system: true }, async (tx) => {
        const removed = await tx
          .delete(privateFiles)
          .where(
            and(eq(privateFiles.id, file.id), notInArray(privateFiles.id, attached(tx))),
          )
          .returning({ id: privateFiles.id });
        // Inside the transaction: if the file cannot be removed this throws and the row comes back.
        if (removed.length > 0) await store?.remove(file.key);
        return removed;
      });
      deleted += rows.length;
    } catch (error) {
      logger.warn("could not remove an unused receipt", {
        key: file.key,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { checked: candidates.length, deleted };
}
