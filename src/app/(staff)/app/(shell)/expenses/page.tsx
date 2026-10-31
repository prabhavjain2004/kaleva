import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionForm, SelectField, TextField } from "@/components/shared/action-form";
import { MoneyText } from "@/components/shared/money-text";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { ReceiptField } from "@/components/staff/receipt-field";
import { getPrivateFileStore } from "@/lib/storage";
import { businessDate } from "@/lib/time";
import { can, requireTenantContext } from "@/modules/access";
import { getExpenseSummary, listExpenseCategories, listExpenses } from "@/modules/expenses";
import { resolveActiveOutlet } from "../../active-outlet";
import { createExpenseAction, createExpenseCategoryAction, decideExpenseAction, markExpensePaidAction } from "./actions";

export const metadata: Metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

/** Expenses (UX_9.3.1): quick entry, a list with a status chip, and a plain note that they are never part of sales. */
export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const ctx = await requireTenantContext();
  const { active } = await resolveActiveOutlet(ctx);
  if (!active || !can(ctx, "expenses.view", { branchId: active.id })) return <NoAccess area="Expenses" />;

  const sp = await searchParams;
  const today = businessDate(new Date(), active.timezone, active.businessDayCutoff);
  const to = sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const from = sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from) ? sp.from : `${today.slice(0, 7)}-01`;
  const [categories, expenses, summary] = await Promise.all([
    listExpenseCategories(ctx),
    listExpenses(ctx, active.id, { from, to }),
    getExpenseSummary(ctx, active.id, { from, to }),
  ]);
  const canManage = can(ctx, "expenses.manage", { branchId: active.id });
  const canApprove = can(ctx, "expenses.approve", { branchId: active.id });
  // Receipt pictures need a private place to keep them; without one the field is simply not offered.
  const receiptsOn = getPrivateFileStore() !== null;
  const categoryOptions = categories.filter((c) => c.active).map((c) => ({ value: c.id, label: c.name }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Expenses"
        description={`Money going out at ${active.name}. Expenses are never counted as sales in any report.`}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Spent, {from} to {to}</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={summary.totalPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Still to pay</CardDescription>
            <CardTitle className="text-2xl">
              <MoneyText paise={summary.pendingPaise} />
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription>Waiting for approval</CardDescription>
            <CardTitle className="text-2xl">{summary.awaitingApproval}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {summary.byCategory.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>By category</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y divide-border">
              {summary.byCategory.map((c) => (
                <li key={c.categoryId} className="flex items-center justify-between py-2">
                  <span>{c.name}</span>
                  <MoneyText paise={c.totalPaise} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>List</CardTitle>
          <form className="flex flex-wrap items-end gap-3 pt-2" action="/app/expenses">
            <TextFieldPlain name="from" label="From" value={from} />
            <TextFieldPlain name="to" label="To" value={to} />
            <button type="submit" className="min-h-11 rounded-(--button-radius) border border-border-strong px-4">
              Show
            </button>
          </form>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {expenses.length === 0 ? (
            <p className="text-text-muted">No expenses in these dates.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Note</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {expenses.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{e.expenseDate}</TableCell>
                    <TableCell>{e.categoryName}</TableCell>
                    <TableCell className="text-text-muted">
                      {e.note ?? ""}
                      {e.hasReceipt ? (
                        <a
                          href={`/api/expenses/${e.id}/receipt`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-sm underline"
                        >
                          View receipt
                        </a>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <MoneyText paise={e.amountPaise} />
                    </TableCell>
                    <TableCell className="flex flex-col gap-2">
                      {e.approvalStatus === "pending" ? (
                        canApprove && e.createdById !== ctx.userId ? (
                          <>
                            <ActionForm action={decideExpenseAction} submit="Approve" pending="Saving" className="gap-2">
                              <input type="hidden" name="expenseId" value={e.id} />
                              <input type="hidden" name="decision" value="approve" />
                            </ActionForm>
                            <ActionForm action={decideExpenseAction} submit="Reject" pending="Saving" submitVariant="outline" className="gap-2">
                              <input type="hidden" name="expenseId" value={e.id} />
                              <input type="hidden" name="decision" value="reject" />
                              <TextField name="note" label="Why" />
                            </ActionForm>
                          </>
                        ) : (
                          <Badge tone="warning">Waiting for approval</Badge>
                        )
                      ) : e.approvalStatus === "rejected" ? (
                        <Badge tone="danger">Rejected</Badge>
                      ) : e.paymentStatus === "paid" ? (
                        <Badge tone="success">Paid</Badge>
                      ) : canManage ? (
                        <>
                          <Badge tone={e.overdue ? "danger" : "warning"}>{e.overdue ? "Overdue" : "To pay"}</Badge>
                          <ActionForm action={markExpensePaidAction} submit="Mark paid" pending="Saving" submitVariant="outline">
                            <input type="hidden" name="expenseId" value={e.id} />
                          </ActionForm>
                        </>
                      ) : (
                        <Badge tone="warning">To pay</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Add an expense</CardTitle>
            </CardHeader>
            <CardContent>
              {categoryOptions.length === 0 ? (
                <p className="text-text-muted">Add a category first, for example Rent or Gas.</p>
              ) : (
                <ActionForm action={createExpenseAction} submit="Save expense" pending="Saving">
                  <input type="hidden" name="branchId" value={active.id} />
                  <SelectField name="categoryId" label="Category" options={categoryOptions} />
                  <TextField name="amount" label="Amount (rupees)" inputMode="decimal" required />
                  <TextField name="expenseDate" label="Date" type="date" defaultValue={today} required />
                  <SelectField name="paymentStatus" label="Paid or still to pay" options={[{ value: "paid", label: "Paid" }, { value: "pending", label: "Still to pay" }]} />
                  <TextField name="dueDate" label="Due date" type="date" hint="For an expense that is still to pay." />
                  <TextField name="note" label="Note" />
                  {receiptsOn ? <ReceiptField branchId={active.id} /> : null}
                </ActionForm>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Categories</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ul className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <li key={c.id}>
                    <Badge>{c.name}</Badge>
                  </li>
                ))}
              </ul>
              <ActionForm action={createExpenseCategoryAction} submit="Add category" pending="Adding">
                <TextField name="name" label="New category" required />
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function TextFieldPlain({ name, label, value }: { name: string; label: string; value: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        type="date"
        name={name}
        defaultValue={value}
        className="h-(--input-height) rounded-(--input-radius) border border-border-strong bg-surface px-3 text-base text-text"
      />
    </label>
  );
}
