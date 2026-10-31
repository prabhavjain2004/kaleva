import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forSystem, withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { MemoryPrivateStore, overridePrivateFileStore } from "@/lib/storage";
import {
  assignPermissionSet,
  createPermissionSet,
  loadTenantContext,
  type TenantContext,
} from "@/modules/access";
import {
  EXPORT_MAX_ACTIVE,
  enqueueExport,
  exportJobs,
  getExportDownload,
  issueExportDownloadToken,
  registerExportBuilder,
  runExportJobs,
} from "@/modules/exports";
import {
  cleanupUnusedReceipts,
  createExpense,
  createExpenseCategory,
  getExpenseReceipt,
  listExpenses,
  uploadReceipt,
} from "@/modules/expenses";
import { privateFiles } from "@/modules/media/schema";
import { createMembership } from "@/modules/tenancy";
import { makeTenant, makeUser, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

const harness = withTestDatabase();
const store = new MemoryPrivateStore();
let A: Tenant;
let B: Tenant;
let cashier: TenantContext;
let viewer: TenantContext;

async function expectApp(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe(code);
    return;
  }
  throw new Error(`expected AppError ${code}`);
}

const receiptPhoto = () =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: "#336699" } })
    .jpeg()
    .toBuffer();

async function jobRow(id: string) {
  return forSystem(async (tx) => {
    const [row] = await tx.select().from(exportJobs).where(eq(exportJobs.id, id));
    return row;
  });
}

beforeAll(async () => {
  harness.db();
  overridePrivateFileStore(store);
  registerExportBuilder("tenant_data", async (ctx) => ({
    fileName: "everything.zip",
    contentType: "application/zip",
    bytes: Buffer.from(`data for ${ctx.orgId}`),
  }));
  A = await makeTenant("pf-a");
  B = await makeTenant("pf-b");
  cashier = await A.cashierCtx();
  // Someone who may see the first outlet's expenses but not record them.
  const staff = await makeUser("pf-viewer");
  await withScope({ orgId: A.orgId, userId: A.owner.id, branchIds: "*" }, (tx) =>
    createMembership(tx, { userId: staff.id, organizationId: A.orgId, kind: "staff" }),
  );
  const viewSet = await createPermissionSet(A.ownerCtx, {
    name: "Expense viewer",
    permissions: ["expenses.view"],
    limits: {},
  });
  await assignPermissionSet(A.ownerCtx, staff.id, {
    permissionSetId: viewSet.id,
    allBranches: false,
    branchIds: [A.branchId],
  });
  viewer = (await loadTenantContext({ userId: staff.id, orgId: A.orgId })) as TenantContext;
}, 180_000);

afterAll(() => overridePrivateFileStore(undefined));

describe("exports in the private file store (braindump A61)", () => {
  it("keeps the finished file in the private store, not in the database, and serves it back", async () => {
    const { exportId } = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Everything" });
    await runExportJobs();
    const row = await jobRow(exportId);
    expect(row?.status).toBe("ready");
    expect(row?.content).toBeNull();
    expect(row?.storageKey).toMatch(new RegExp(`^org/${A.orgId}/exports/.+\\.zip$`));
    expect(store.files.has(row?.storageKey as string)).toBe(true);

    const file = await getExportDownload(A.ownerCtx, issueExportDownloadToken(exportId, A.orgId));
    expect(file.contentType).toBe("application/zip");
    expect(file.bytes.toString()).toBe(`data for ${A.orgId}`);
  });

  it("a missing stored file reads as an expired link, not an error", async () => {
    const { exportId } = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Lost" });
    await runExportJobs();
    store.files.delete((await jobRow(exportId))?.storageKey as string);
    await expectApp(
      getExportDownload(A.ownerCtx, issueExportDownloadToken(exportId, A.orgId)),
      "not_found",
    );
  });

  it("the expiry job removes the file from the store and clears the row", async () => {
    const { exportId } = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Short lived" });
    await runExportJobs();
    const key = (await jobRow(exportId))?.storageKey as string;
    expect(store.files.has(key)).toBe(true);

    const later = new Date(Date.now() + 25 * 3_600_000);
    const run = await runExportJobs({ now: later });
    expect(run.expired).toBeGreaterThanOrEqual(1);
    expect(store.files.has(key)).toBe(false);
    const row = await jobRow(exportId);
    expect(row?.status).toBe("expired");
    expect(row?.storageKey).toBeNull();
    await expectApp(
      getExportDownload(A.ownerCtx, issueExportDownloadToken(exportId, A.orgId)),
      "not_found",
    );
  });

  it("a file that cannot be removed keeps its row, so the next run tries again", async () => {
    const { exportId } = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Stuck" });
    await runExportJobs();
    const key = (await jobRow(exportId))?.storageKey as string;
    const failing = new MemoryPrivateStore();
    failing.files.set(key, { body: Buffer.from("x"), contentType: "application/zip" });
    failing.remove = async () => {
      throw new Error("store is down");
    };
    overridePrivateFileStore(failing);
    try {
      await runExportJobs({ now: new Date(Date.now() + 25 * 3_600_000) });
      expect((await jobRow(exportId))?.status).toBe("ready");
    } finally {
      overridePrivateFileStore(store);
    }
    await runExportJobs({ now: new Date(Date.now() + 25 * 3_600_000) });
    expect((await jobRow(exportId))?.status).toBe("expired");
    expect(store.files.has(key)).toBe(false);
  });

  it("with no private store the file stays in the database as before", async () => {
    overridePrivateFileStore(null);
    try {
      const { exportId } = await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Fallback" });
      await runExportJobs();
      const row = await jobRow(exportId);
      expect(row?.status).toBe("ready");
      expect(row?.storageKey).toBeNull();
      expect(row?.content?.toString()).toBe(`data for ${A.orgId}`);
      const file = await getExportDownload(A.ownerCtx, issueExportDownloadToken(exportId, A.orgId));
      expect(file.bytes.toString()).toBe(`data for ${A.orgId}`);
    } finally {
      overridePrivateFileStore(store);
    }
  });

  it("limits how many exports a restaurant can have waiting, even when asked at the same moment", async () => {
    // Nothing is running the job in this test, so requests stay queued.
    const results = await Promise.allSettled(
      Array.from({ length: EXPORT_MAX_ACTIVE + 3 }, (_, i) =>
        enqueueExport(B.ownerCtx, { kind: "tenant_data", what: `Burst ${i}` }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(EXPORT_MAX_ACTIVE);
    const refused = results.filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(3);
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({ code: "rule_violation" });
    // Another restaurant is not held up by it.
    await enqueueExport(A.ownerCtx, { kind: "tenant_data", what: "Not blocked" });
    // Once the queue is worked off, the restaurant can ask again.
    await runExportJobs({ limit: 20 });
    await enqueueExport(B.ownerCtx, { kind: "tenant_data", what: "After the queue cleared" });
  });
});

describe("expense receipts (braindump A63)", () => {
  let categoryId: string;
  let expenseId: string;
  let receiptId: string;

  beforeAll(async () => {
    categoryId = (await createExpenseCategory(A.ownerCtx, { name: "Gas" })).id;
  });

  it("stores the picture privately and attaches it to a new expense", async () => {
    receiptId = (await uploadReceipt(A.ownerCtx, A.branchId, await receiptPhoto())).id;
    const stored = store.files.get(`org/${A.orgId}/receipts/${receiptId}.webp`);
    expect(stored).toBeDefined();
    // Stored as WebP, written again from the pixels.
    expect(stored?.contentType).toBe("image/webp");
    expect((await sharp(stored?.body).metadata()).format).toBe("webp");

    const saved = await createExpense(A.ownerCtx, A.branchId, {
      categoryId,
      amountPaise: 45_000,
      expenseDate: "2026-10-20",
      paymentStatus: "paid",
      receiptId,
    });
    expenseId = saved.id;
    const listed = await listExpenses(A.ownerCtx, A.branchId);
    expect(listed.find((e) => e.id === expenseId)?.hasReceipt).toBe(true);
  });

  it("a person who may see the outlet's expenses can open it", async () => {
    const file = await getExpenseReceipt(viewer, expenseId);
    expect(file.contentType).toBe("image/webp");
    expect((await sharp(file.bytes).metadata()).width).toBe(300);
  });

  it("a viewer cannot upload; another restaurant, and someone with no expenses access, cannot open it", async () => {
    await expectApp(uploadReceipt(viewer, A.branchId, await receiptPhoto()), "forbidden");
    await expectApp(getExpenseReceipt(B.ownerCtx, expenseId), "not_found");
    await expectApp(getExpenseReceipt(cashier, expenseId), "not_found");
  });

  it("an expense without a receipt has nothing to open", async () => {
    const plain = await createExpense(A.ownerCtx, A.branchId, {
      categoryId,
      amountPaise: 1_000,
      expenseDate: "2026-10-20",
      paymentStatus: "paid",
    });
    await expectApp(getExpenseReceipt(A.ownerCtx, plain.id), "not_found");
  });

  it("a receipt can be used once, only by the person who uploaded it, and only in its own restaurant", async () => {
    await expectApp(
      createExpense(A.ownerCtx, A.branchId, {
        categoryId,
        amountPaise: 2_000,
        expenseDate: "2026-10-21",
        paymentStatus: "paid",
        receiptId, // already used above
      }),
      "validation_failed",
    );
    const mine = (await uploadReceipt(A.ownerCtx, A.branchId, await receiptPhoto())).id;
    // Another restaurant's owner cannot attach A's upload to their own expense.
    const bCategory = (await createExpenseCategory(B.ownerCtx, { name: "Rent" })).id;
    await expectApp(
      createExpense(B.ownerCtx, B.branchId, {
        categoryId: bCategory,
        amountPaise: 2_000,
        expenseDate: "2026-10-21",
        paymentStatus: "paid",
        receiptId: mine,
      }),
      "validation_failed",
    );
    await expectApp(
      createExpense(A.ownerCtx, A.branchId, {
        categoryId,
        amountPaise: 2_000,
        expenseDate: "2026-10-21",
        paymentStatus: "paid",
        receiptId: "not-an-id",
      }),
      "validation_failed",
    );
  });

  it("only people who may record expenses can upload, and a bad file is refused", async () => {
    await expectApp(uploadReceipt(cashier, A.branchId, await receiptPhoto()), "forbidden");
    await expectApp(uploadReceipt(B.ownerCtx, A.branchId, await receiptPhoto()), "forbidden");
    await expectApp(uploadReceipt(A.ownerCtx, A.branchId, Buffer.from("not a picture")), "validation_failed");
  });

  it("without a private store, uploading says it is not switched on", async () => {
    overridePrivateFileStore(null);
    try {
      await expectApp(uploadReceipt(A.ownerCtx, A.branchId, await receiptPhoto()), "rule_violation");
    } finally {
      overridePrivateFileStore(store);
    }
  });

  it("cleanup removes old unattached receipts and keeps attached and recent ones", async () => {
    const orphan = (await uploadReceipt(A.ownerCtx, A.branchId, await receiptPhoto())).id;
    const recent = (await uploadReceipt(A.ownerCtx, A.branchId, await receiptPhoto())).id;
    const longAgo = new Date(Date.now() - 30 * 24 * 3_600_000);
    await forSystem((tx) =>
      tx
        .update(privateFiles)
        .set({ createdAt: longAgo })
        .where(eq(privateFiles.id, orphan)),
    );
    // The receipt on the saved expense is also old, but it is in use.
    await forSystem((tx) =>
      tx.update(privateFiles).set({ createdAt: longAgo }).where(eq(privateFiles.id, receiptId)),
    );

    const orphanKey = `org/${A.orgId}/receipts/${orphan}.webp`;
    expect(store.files.has(orphanKey)).toBe(true);
    const result = await cleanupUnusedReceipts();
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(store.files.has(orphanKey)).toBe(false);
    expect(store.files.has(`org/${A.orgId}/receipts/${receiptId}.webp`)).toBe(true);
    expect(store.files.has(`org/${A.orgId}/receipts/${recent}.webp`)).toBe(true);
    const rows = await forSystem((tx) => tx.select({ id: privateFiles.id }).from(privateFiles));
    expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining([receiptId, recent]));
    expect(rows.map((r) => r.id)).not.toContain(orphan);
  });
});
