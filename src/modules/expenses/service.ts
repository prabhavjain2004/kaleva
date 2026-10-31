import { and, asc, desc, eq, gte, lte, sql } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { readBackOfficeSettings } from "@/modules/inventory";
import { assertBranchVisible } from "@/modules/tenancy";
import { claimReceipt } from "./receipts";
import { expenseCategories, expenseEntries, type ExpenseApproval } from "./schema";

/**
 * Expenses (Tech_9.3, PRD_9.3, UX_9.3). Quick entry with a category, date and payment status.
 * An expense above the restaurant's limit waits for someone other than its author to approve it.
 * Expenses are never sales: no sales report reads these tables.
 *
 * A receipt picture can be attached when the expense is saved. It lives in the private file store and is read back
 * only through `getExpenseReceipt` (see receipts.ts).
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function needView(ctx: TenantContext, branchId?: string): void {
  if (!can(ctx, "expenses.view", branchId ? { branchId } : undefined)) {
    throw AppError.forbidden("You do not have permission to see expenses.");
  }
}
function needManage(ctx: TenantContext, branchId?: string): void {
  if (!can(ctx, "expenses.manage", branchId ? { branchId } : undefined)) {
    throw AppError.forbidden("You do not have permission to record expenses.");
  }
}

/* ---------- Categories ---------- */

export type ExpenseCategoryView = { id: string; name: string; description: string | null; active: boolean };

export const listExpenseCategories = defineService(
  "expenses.listExpenseCategories",
  async (ctx: TenantContext): Promise<ExpenseCategoryView[]> => {
    needView(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx.select().from(expenseCategories).orderBy(asc(expenseCategories.name));
      return rows.map((c) => ({ id: c.id, name: c.name, description: c.description, active: c.active }));
    });
  },
);

export const createExpenseCategory = defineService(
  "expenses.createExpenseCategory",
  async (ctx: TenantContext, input: { name: string; description?: string }): Promise<{ id: string }> => {
    needManage(ctx);
    const name = input.name?.trim() ?? "";
    if (name.length < 2 || name.length > 60) {
      throw AppError.validation("Enter a name of 2 to 60 characters.", { name: ["Enter a name of 2 to 60 characters."] });
    }
    return forTenant(ctx, async (tx) => {
      const dup = await tx.select({ id: expenseCategories.id }).from(expenseCategories).where(sql`lower(${expenseCategories.name}) = lower(${name})`).limit(1);
      if (dup.length > 0) {
        throw AppError.validation("There is already a category with that name.", { name: ["There is already a category with that name."] });
      }
      const [row] = await tx
        .insert(expenseCategories)
        .values({ organizationId: ctx.orgId, name, description: input.description?.trim() || null })
        .returning({ id: expenseCategories.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "expense_category.created",
        entity: { type: "expense_category", id: row.id },
        after: { name },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

/* ---------- Entries ---------- */

export type ExpenseInput = {
  categoryId: string;
  amountPaise: number;
  expenseDate: string;
  dueDate?: string;
  paymentStatus: "paid" | "pending";
  note?: string;
  /** The id from `uploadReceipt`. Optional. */
  receiptId?: string;
};

export type ExpenseView = {
  id: string;
  branchId: string;
  categoryId: string;
  categoryName: string;
  amountPaise: number;
  expenseDate: string;
  dueDate: string | null;
  paymentStatus: "paid" | "pending";
  approvalStatus: ExpenseApproval;
  note: string | null;
  createdById: string;
  overdue: boolean;
  hasReceipt: boolean;
};

function validate(input: ExpenseInput): void {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw AppError.validation("Enter the amount.", { amount: ["Enter the amount."] });
  }
  if (!DATE.test(input.expenseDate)) {
    throw AppError.validation("Enter the date of the expense.", { expenseDate: ["Enter the date of the expense."] });
  }
  if (input.dueDate && !DATE.test(input.dueDate)) {
    throw AppError.validation("Enter the due date as a date.", { dueDate: ["Enter the due date as a date."] });
  }
  if (input.paymentStatus !== "paid" && input.paymentStatus !== "pending") {
    throw AppError.validation("Choose paid or pending.", { paymentStatus: ["Choose paid or pending."] });
  }
  if ((input.note?.length ?? 0) > 300) {
    throw AppError.validation("Keep the note under 300 characters.", { note: ["Keep the note under 300 characters."] });
  }
}

export const createExpense = defineService(
  "expenses.createExpense",
  async (ctx: TenantContext, branchId: string, input: ExpenseInput): Promise<{ id: string; approvalStatus: ExpenseApproval }> => {
    needManage(ctx, branchId);
    validate(input);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const [cat] = await tx.select({ id: expenseCategories.id, active: expenseCategories.active }).from(expenseCategories).where(eq(expenseCategories.id, input.categoryId)).limit(1);
      if (!cat) throw AppError.notFound("Category not found.");
      if (!cat.active) throw AppError.rule("That category is switched off.");
      const settings = await readBackOfficeSettings(tx, ctx.orgId);
      const needsApproval =
        settings.expenseApprovalAbovePaise !== null && input.amountPaise > settings.expenseApprovalAbovePaise;
      const approvalStatus: ExpenseApproval = needsApproval ? "pending" : "not_required";
      const receiptId = await claimReceipt(tx, ctx, input.receiptId);
      const now = new Date();
      const [row] = await tx
        .insert(expenseEntries)
        .values({
          organizationId: ctx.orgId,
          branchId,
          categoryId: input.categoryId,
          amountPaise: input.amountPaise,
          expenseDate: input.expenseDate,
          dueDate: input.dueDate ?? null,
          paymentStatus: input.paymentStatus,
          paidAt: input.paymentStatus === "paid" ? now : null,
          note: input.note?.trim() || null,
          receiptAssetId: receiptId,
          approvalStatus,
          createdById: ctx.userId,
        })
        .returning({ id: expenseEntries.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "expense.created",
        entity: { type: "expense", id: row.id },
        after: { amountPaise: input.amountPaise, categoryId: input.categoryId, approvalStatus, receipt: receiptId !== null },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id, approvalStatus };
    });
  },
);

export const listExpenses = defineService(
  "expenses.listExpenses",
  async (
    ctx: TenantContext,
    branchId: string,
    filter: { from?: string; to?: string; categoryId?: string; paymentStatus?: "paid" | "pending"; limit?: number } = {},
  ): Promise<ExpenseView[]> => {
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const where = [eq(expenseEntries.branchId, branchId)];
      if (filter.from) where.push(gte(expenseEntries.expenseDate, filter.from));
      if (filter.to) where.push(lte(expenseEntries.expenseDate, filter.to));
      if (filter.categoryId) where.push(eq(expenseEntries.categoryId, filter.categoryId));
      if (filter.paymentStatus) where.push(eq(expenseEntries.paymentStatus, filter.paymentStatus));
      const rows = await tx
        .select({ e: expenseEntries, categoryName: expenseCategories.name })
        .from(expenseEntries)
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenseEntries.categoryId))
        .where(and(...where))
        .orderBy(desc(expenseEntries.expenseDate), desc(expenseEntries.createdAt))
        .limit(Math.min(filter.limit ?? 100, 500));
      const today = new Date().toISOString().slice(0, 10);
      return rows.map(({ e, categoryName }) => ({
        id: e.id,
        branchId: e.branchId,
        categoryId: e.categoryId,
        categoryName,
        amountPaise: e.amountPaise,
        expenseDate: e.expenseDate,
        dueDate: e.dueDate,
        paymentStatus: e.paymentStatus as "paid" | "pending",
        approvalStatus: e.approvalStatus as ExpenseApproval,
        note: e.note,
        createdById: e.createdById,
        overdue: e.paymentStatus === "pending" && !!e.dueDate && e.dueDate < today,
        hasReceipt: e.receiptAssetId !== null,
      }));
    });
  },
);

export const markExpensePaid = defineService(
  "expenses.markExpensePaid",
  async (ctx: TenantContext, expenseId: string): Promise<void> => {
    needManage(ctx);
    return forTenant(ctx, async (tx) => {
      const [e] = await tx.select().from(expenseEntries).where(eq(expenseEntries.id, expenseId)).for("update");
      if (!e || !can(ctx, "expenses.manage", { branchId: e.branchId })) throw AppError.notFound("Expense not found.");
      if (e.approvalStatus === "pending" || e.approvalStatus === "rejected") {
        throw AppError.rule("An expense waiting for approval, or rejected, cannot be marked paid.");
      }
      if (e.paymentStatus === "paid") return;
      await tx.update(expenseEntries).set({ paymentStatus: "paid", paidAt: new Date(), updatedAt: new Date() }).where(eq(expenseEntries.id, expenseId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: e.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "expense.paid",
        entity: { type: "expense", id: expenseId },
        after: { amountPaise: e.amountPaise },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

/** Approve or reject an expense above the limit. Nobody decides their own (also a database check). */
export const decideExpense = defineService(
  "expenses.decideExpense",
  async (ctx: TenantContext, expenseId: string, decision: { approve: boolean; note?: string }): Promise<void> => {
    if (!can(ctx, "expenses.approve")) throw AppError.forbidden("You do not have permission to approve expenses.");
    return forTenant(ctx, async (tx) => {
      const [e] = await tx.select().from(expenseEntries).where(eq(expenseEntries.id, expenseId)).for("update");
      if (!e || !can(ctx, "expenses.approve", { branchId: e.branchId })) throw AppError.notFound("Expense not found.");
      if (e.approvalStatus !== "pending") throw AppError.rule("This expense is not waiting for a decision.");
      if (e.createdById === ctx.userId) throw AppError.forbidden("You cannot approve an expense you recorded yourself.");
      if (!decision.approve && (decision.note?.trim().length ?? 0) < 3) {
        throw AppError.validation("Say why you are rejecting it.", { note: ["Say why you are rejecting it."] });
      }
      await tx
        .update(expenseEntries)
        .set({
          approvalStatus: decision.approve ? "approved" : "rejected",
          decidedById: ctx.userId,
          decidedAt: new Date(),
          decisionNote: decision.note?.trim() || null,
          updatedAt: new Date(),
        })
        .where(eq(expenseEntries.id, expenseId));
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: e.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: decision.approve ? "expense.approved" : "expense.rejected",
        entity: { type: "expense", id: expenseId },
        after: { amountPaise: e.amountPaise },
        reason: decision.note?.trim() || null,
        requestId: ctx.requestId ?? null,
      });
    });
  },
);

export type ExpenseSummary = {
  totalPaise: number;
  pendingPaise: number;
  awaitingApproval: number;
  byCategory: { categoryId: string; name: string; totalPaise: number }[];
};

/** Totals for a period. Rejected expenses are left out; this never includes anything from sales. */
export const getExpenseSummary = defineService(
  "expenses.getExpenseSummary",
  async (ctx: TenantContext, branchId: string, range: { from: string; to: string }): Promise<ExpenseSummary> => {
    needView(ctx, branchId);
    if (!DATE.test(range.from) || !DATE.test(range.to)) throw AppError.validation("Choose the dates.");
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({
          categoryId: expenseEntries.categoryId,
          name: expenseCategories.name,
          total: sql<string>`sum(${expenseEntries.amountPaise})`,
          pending: sql<string>`coalesce(sum(case when ${expenseEntries.paymentStatus} = 'pending' then ${expenseEntries.amountPaise} else 0 end), 0)`,
          awaiting: sql<string>`count(*) filter (where ${expenseEntries.approvalStatus} = 'pending')`,
        })
        .from(expenseEntries)
        .innerJoin(expenseCategories, eq(expenseCategories.id, expenseEntries.categoryId))
        .where(
          and(
            eq(expenseEntries.branchId, branchId),
            gte(expenseEntries.expenseDate, range.from),
            lte(expenseEntries.expenseDate, range.to),
            sql`${expenseEntries.approvalStatus} <> 'rejected'`,
          ),
        )
        .groupBy(expenseEntries.categoryId, expenseCategories.name)
        .orderBy(desc(sql`sum(${expenseEntries.amountPaise})`));
      return {
        totalPaise: rows.reduce((s, r) => s + Number(r.total), 0),
        pendingPaise: rows.reduce((s, r) => s + Number(r.pending), 0),
        awaitingApproval: rows.reduce((s, r) => s + Number(r.awaiting), 0),
        byCategory: rows.map((r) => ({ categoryId: r.categoryId, name: r.name, totalPaise: Number(r.total) })),
      };
    });
  },
);
