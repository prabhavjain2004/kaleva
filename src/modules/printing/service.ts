import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, lt, or, sql } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { adoptOrganization, withScope } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { formatInZone } from "@/lib/time";
import { registerOutboxConsumer } from "@/lib/outbox";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { getReceiptViewData, taxDisplayLines } from "@/modules/billing";
import { bills } from "@/modules/billing/schema";
import { preparationTickets, ticketItems } from "@/modules/orders/schema";
import { stations } from "@/modules/stations/schema";
import { tables } from "@/modules/tables/schema";
import { assertBranchVisible } from "@/modules/tenancy";
import { receiptDocument, ticketDocument, type TicketPrintData } from "./documents";
import { encodeEscPos, renderPlainText } from "./escpos";
import {
  printJobs,
  printers,
  type PrintDocument,
  type PrintKind,
  type PrintStatus,
  type PrinterKind,
} from "./schema";

/**
 * Printers and the print queue (Tech_9.5, PRD_9.5.1). The on-screen kitchen workflow is complete
 * without printers. A job waits in the queue until something prints it, so an offline printer never
 * delays an order. Two ways to print: the browser (no setup, a print page), and a local bridge that
 * collects jobs with an API key and sends them to a thermal printer as ESC/POS.
 */
export const BRIDGE_MAX_ATTEMPTS = 5;
/** A job handed to a bridge is not handed out again for this long. */
const BRIDGE_HOLD_MS = 30_000;

function needView(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "settings.view", { branchId })) throw AppError.forbidden("You do not have permission to see printers.");
}
function needManage(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "settings.manage", { branchId })) throw AppError.forbidden("You do not have permission to change printers.");
}

/* ---------- Printers ---------- */

export type PrinterView = {
  id: string;
  name: string;
  kind: PrinterKind;
  stationId: string | null;
  paperWidthMm: number;
  autoPrintTickets: boolean;
  active: boolean;
};

export const listPrinters = defineService(
  "printing.listPrinters",
  async (ctx: TenantContext, branchId: string): Promise<PrinterView[]> => {
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx.select().from(printers).where(eq(printers.branchId, branchId)).orderBy(asc(printers.name));
      return rows.map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind as PrinterKind,
        stationId: p.stationId,
        paperWidthMm: p.paperWidthMm,
        autoPrintTickets: p.autoPrintTickets,
        active: p.active,
      }));
    });
  },
);

export type PrinterInput = {
  id?: string;
  name: string;
  kind: PrinterKind;
  stationId?: string | null;
  paperWidthMm: number;
  autoPrintTickets: boolean;
  active: boolean;
};

export const savePrinter = defineService(
  "printing.savePrinter",
  async (ctx: TenantContext, branchId: string, input: PrinterInput): Promise<{ id: string }> => {
    needManage(ctx, branchId);
    const name = input.name?.trim() ?? "";
    if (name.length < 2 || name.length > 40) {
      throw AppError.validation("Enter a name of 2 to 40 characters.", { name: ["Enter a name of 2 to 40 characters."] });
    }
    if (input.kind !== "browser" && input.kind !== "bridge") throw AppError.validation("Choose how this printer connects.");
    if (input.paperWidthMm !== 58 && input.paperWidthMm !== 80) throw AppError.validation("Choose 58 mm or 80 mm paper.");
    if (input.autoPrintTickets && input.kind !== "bridge") {
      throw AppError.rule("Only a printer connected through the bridge can print tickets by itself. A browser prints when you press Print.");
    }
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      if (input.stationId) {
        const [st] = await tx.select({ id: stations.id }).from(stations).where(and(eq(stations.id, input.stationId), eq(stations.branchId, branchId))).limit(1);
        if (!st) throw AppError.notFound("Kitchen counter not found.");
      }
      const values = {
        name,
        kind: input.kind,
        stationId: input.stationId ?? null,
        paperWidthMm: input.paperWidthMm,
        autoPrintTickets: input.autoPrintTickets,
        active: input.active,
      };
      let id = input.id;
      if (id) {
        const updated = await tx.update(printers).set({ ...values, updatedAt: new Date() }).where(and(eq(printers.id, id), eq(printers.branchId, branchId))).returning({ id: printers.id });
        if (updated.length === 0) throw AppError.notFound("Printer not found.");
      } else {
        const [row] = await tx.insert(printers).values({ organizationId: ctx.orgId, branchId, ...values }).returning({ id: printers.id });
        if (!row) throw new Error("Insert returned no row");
        id = row.id;
      }
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "printer.saved",
        entity: { type: "printer", id },
        after: values,
        requestId: ctx.requestId ?? null,
      });
      return { id };
    });
  },
);

/* ---------- Jobs ---------- */

export async function enqueuePrintJob(
  tx: Tx,
  input: {
    organizationId: string;
    branchId: string;
    printerId: string | null;
    kind: PrintKind;
    subjectId: string;
    document: PrintDocument;
  },
): Promise<string | null> {
  const rows = await tx
    .insert(printJobs)
    .values({
      organizationId: input.organizationId,
      branchId: input.branchId,
      printerId: input.printerId,
      kind: input.kind,
      subjectId: input.subjectId,
      document: input.document,
    })
    .onConflictDoNothing()
    .returning({ id: printJobs.id });
  return rows[0]?.id ?? null;
}

async function pickPrinter(tx: Tx, branchId: string, printerId?: string) {
  const rows = await tx.select().from(printers).where(and(eq(printers.branchId, branchId), eq(printers.active, true)));
  const printer = printerId ? rows.find((p) => p.id === printerId) : rows[0];
  if (printerId && !printer) throw AppError.notFound("Printer not found.");
  return printer ?? null;
}

export type PrintJobView = {
  id: string;
  kind: PrintKind;
  status: PrintStatus;
  title: string;
  printerId: string | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  printedAt: Date | null;
};

export const listPrintJobs = defineService(
  "printing.listPrintJobs",
  async (ctx: TenantContext, branchId: string): Promise<PrintJobView[]> => {
    needView(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx.select().from(printJobs).where(eq(printJobs.branchId, branchId)).orderBy(desc(printJobs.createdAt)).limit(30);
      return rows.map((j) => ({
        id: j.id,
        kind: j.kind as PrintKind,
        status: j.status as PrintStatus,
        title: j.document.title,
        printerId: j.printerId,
        attempts: j.attempts,
        lastError: j.lastError,
        createdAt: j.createdAt,
        printedAt: j.printedAt,
      }));
    });
  },
);

/** A test page, so setup can be checked before the first real order (UX_9.5.1). */
export const printTestPage = defineService(
  "printing.printTestPage",
  async (ctx: TenantContext, branchId: string, printerId: string): Promise<{ jobId: string }> => {
    needManage(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const printer = await pickPrinter(tx, branchId, printerId);
      if (!printer) throw AppError.notFound("Printer not found.");
      const doc: PrintDocument = {
        title: "Test page",
        lines: [
          { text: "Kaleva", align: "center", bold: true, large: true },
          { text: "Test page", align: "center" },
          { text: printer.name, align: "center" },
          { text: "If you can read this, printing works.", align: "center" },
        ],
      };
      const jobId = await enqueuePrintJob(tx, { organizationId: ctx.orgId, branchId, printerId, kind: "test", subjectId: randomUUID(), document: doc });
      if (!jobId) throw new Error("Could not queue the test page");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "print_job.created",
        entity: { type: "print_job", id: jobId },
        after: { kind: "test" },
        requestId: ctx.requestId ?? null,
      });
      return { jobId };
    });
  },
);

export const printReceipt = defineService(
  "printing.printReceipt",
  async (ctx: TenantContext, billId: string, printerId?: string): Promise<{ jobId: string }> => {
    if (!can(ctx, "billing.view")) throw AppError.forbidden("You do not have permission to see bills.");
    // Loaded with the person's own access: a bill outside their outlets is simply not found.
    const bill = await forTenant(ctx, async (tx) => {
      const [b] = await tx.select({ id: bills.id, branchId: bills.branchId }).from(bills).where(eq(bills.id, billId)).limit(1);
      if (!b) throw AppError.notFound("Bill not found.");
      await assertBranchVisible(tx, b.branchId);
      return b;
    });
    const data = await getReceiptViewData(billId, ctx.orgId);
    return forTenant(ctx, async (tx) => {
      const printer = await pickPrinter(tx, bill.branchId, printerId);
      const width = printer?.paperWidthMm ?? 80;
      const doc = receiptDocument(
        {
          restaurantName: data.restaurantName,
          legalName: data.legalName,
          branchName: data.branchName,
          branchAddress: data.branchAddress,
          gstin: data.gstin,
          invoiceNumber: data.invoiceNumber,
          invoiceDate: data.invoiceDate,
          tableLabel: data.tableLabel,
          billDate: data.billDate,
          lines: data.lines.filter((l) => l.status !== "voided").map((l) => ({
            quantity: l.quantity,
            name: l.variantName && l.variantName !== "Standard" ? `${l.itemName} (${l.variantName})` : l.itemName,
            netPaise: l.netPaise,
          })),
          subtotalPaise: data.subtotalPaise,
          discountPaise: data.discountPaise,
          serviceChargePaise: data.serviceChargePaise,
          taxTotalPaise: data.taxTotalPaise,
          taxLines: taxDisplayLines(data.taxBreakup),
          roundOffPaise: data.roundOffPaise,
          totalPaise: data.totalPaise,
          payments: data.payments.map((p) => ({ method: p.method, amountPaise: p.amountPaise })),
        },
        width,
      );
      const jobId = await enqueuePrintJob(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        printerId: printer?.id ?? null,
        kind: "receipt",
        subjectId: randomUUID(),
        document: doc,
      });
      if (!jobId) throw new Error("Could not queue the receipt");
      await audit(tx, {
        organizationId: ctx.orgId,
        branchId: bill.branchId,
        actor: { type: "staff", id: ctx.userId },
        action: "print_job.created",
        entity: { type: "print_job", id: jobId },
        after: { kind: "receipt", billId },
        requestId: ctx.requestId ?? null,
      });
      return { jobId };
    });
  },
);

export type PrintJobDetail = PrintJobView & { text: string; paperWidthMm: number };

/** The page the browser prints (UX_9.5.1): the same layout, as plain text. */
export const getPrintJob = defineService(
  "printing.getPrintJob",
  async (ctx: TenantContext, jobId: string): Promise<PrintJobDetail> => {
    return forTenant(ctx, async (tx) => {
      const [job] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId)).limit(1);
      if (!job || !can(ctx, "settings.view", { branchId: job.branchId })) {
        // Receipts and tickets are also printed by the people who work the counter.
        if (!job || !(can(ctx, "billing.view", { branchId: job.branchId }) || can(ctx, "tickets.view", { branchId: job.branchId }))) {
          throw AppError.notFound("Print job not found.");
        }
      }
      let width = 80;
      if (job.printerId) {
        const [p] = await tx.select({ w: printers.paperWidthMm }).from(printers).where(eq(printers.id, job.printerId)).limit(1);
        width = p?.w ?? 80;
      }
      return {
        id: job.id,
        kind: job.kind as PrintKind,
        status: job.status as PrintStatus,
        title: job.document.title,
        printerId: job.printerId,
        attempts: job.attempts,
        lastError: job.lastError,
        createdAt: job.createdAt,
        printedAt: job.printedAt,
        text: renderPlainText(job.document, width),
        paperWidthMm: width,
      };
    });
  },
);

export const markPrintJob = defineService(
  "printing.markPrintJob",
  async (ctx: TenantContext, jobId: string, outcome: { ok: boolean; error?: string }): Promise<void> => {
    await forTenant(ctx, async (tx) => {
      const [job] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId)).for("update");
      if (!job || !(can(ctx, "billing.view", { branchId: job.branchId }) || can(ctx, "tickets.view", { branchId: job.branchId }) || can(ctx, "settings.view", { branchId: job.branchId }))) {
        throw AppError.notFound("Print job not found.");
      }
      if (job.status === "printed") return;
      await tx
        .update(printJobs)
        .set(
          outcome.ok
            ? { status: "printed", printedAt: new Date(), lastError: null, updatedAt: new Date() }
            : { status: "failed", lastError: (outcome.error ?? "The print did not finish.").slice(0, 200), updatedAt: new Date() },
        )
        .where(eq(printJobs.id, jobId));
    });
  },
);

/* ---------- The bridge (called after the API key has been checked) ---------- */

export type BridgeJob = { id: string; kind: PrintKind; paperWidthMm: number; escposBase64: string };

/** Hands queued jobs for bridge printers of one outlet to the bridge. A job is not handed out again for 30 seconds. */
export async function claimBridgeJobs(organizationId: string, branchId: string, limit = 10): Promise<BridgeJob[]> {
  return withScope({ orgId: organizationId, branchIds: [branchId] }, async (tx) => {
    const now = new Date();
    const held = new Date(now.getTime() - BRIDGE_HOLD_MS);
    const rows = await tx
      .select({ job: printJobs, width: printers.paperWidthMm })
      .from(printJobs)
      .innerJoin(printers, and(eq(printers.id, printJobs.printerId), eq(printers.kind, "bridge"), eq(printers.active, true)))
      .where(
        and(
          eq(printJobs.branchId, branchId),
          eq(printJobs.status, "queued"),
          or(eq(printJobs.attempts, 0), lt(printJobs.updatedAt, held)),
        ),
      )
      .orderBy(asc(printJobs.createdAt))
      .limit(Math.min(Math.max(limit, 1), 25))
      .for("update", { of: printJobs, skipLocked: true });
    const out: BridgeJob[] = [];
    for (const { job, width } of rows) {
      if (job.attempts >= BRIDGE_MAX_ATTEMPTS) {
        await tx.update(printJobs).set({ status: "failed", lastError: "The printer did not confirm after several tries.", updatedAt: now }).where(eq(printJobs.id, job.id));
        continue;
      }
      await tx.update(printJobs).set({ attempts: sql`${printJobs.attempts} + 1`, updatedAt: now }).where(eq(printJobs.id, job.id));
      out.push({ id: job.id, kind: job.kind as PrintKind, paperWidthMm: width, escposBase64: encodeEscPos(job.document, width).toString("base64") });
    }
    return out;
  });
}

export async function ackBridgeJob(
  organizationId: string,
  branchId: string,
  jobId: string,
  outcome: { ok: boolean; error?: string },
): Promise<boolean> {
  return withScope({ orgId: organizationId, branchIds: [branchId] }, async (tx) => {
    const updated = await tx
      .update(printJobs)
      .set(
        outcome.ok
          ? { status: "printed", printedAt: new Date(), lastError: null, updatedAt: new Date() }
          : { lastError: (outcome.error ?? "The printer reported a problem.").slice(0, 200), updatedAt: new Date() },
      )
      .where(and(eq(printJobs.id, jobId), eq(printJobs.branchId, branchId), eq(printJobs.status, "queued")))
      .returning({ id: printJobs.id });
    return updated.length > 0;
  });
}

/* ---------- Tickets print themselves (Tech_9.5.1) ---------- */

/** Call at the start of any job route that dispatches outbox events. Safe to call repeatedly. */
export function registerPrintingConsumer(): void {
  registerOutboxConsumer({
    name: "printing",
    handles: (type) => type === "ticket.created",
    handle: async (tx, event) => {
      const p = (event.payload ?? {}) as Record<string, unknown>;
      const ticketId = typeof p.ticketId === "string" ? p.ticketId : event.aggregateId;
      if (!event.branchId) return;
      await adoptOrganization(tx, event.organizationId);
      const queue = await tx
        .select()
        .from(printers)
        .where(and(eq(printers.branchId, event.branchId), eq(printers.active, true), eq(printers.autoPrintTickets, true), eq(printers.kind, "bridge")));
      const stationId = typeof p.stationId === "string" ? p.stationId : null;
      // A printer prints tickets from the moment it was added, not the ones already in the kitchen.
      const wanted = queue.filter(
        (pr) => (!pr.stationId || pr.stationId === stationId) && pr.createdAt <= event.createdAt,
      );
      if (wanted.length === 0) return;

      const [t] = await tx
        .select({ ticket: preparationTickets, tableLabel: tables.label, stationName: stations.name })
        .from(preparationTickets)
        .innerJoin(tables, eq(tables.id, preparationTickets.tableId))
        .leftJoin(stations, eq(stations.id, preparationTickets.stationId))
        .where(eq(preparationTickets.id, ticketId))
        .limit(1);
      if (!t) return;
      const items = await tx.select().from(ticketItems).where(eq(ticketItems.ticketId, ticketId));
      const data: TicketPrintData = {
        orderNumber: t.ticket.orderNumber,
        tableLabel: t.tableLabel,
        stationName: t.stationName ?? "Kitchen",
        at: formatInZone(event.createdAt, "Asia/Kolkata", { timeStyle: "short" }),
        items: items.map((i) => ({
          quantity: i.quantity,
          name: i.itemName,
          variant: i.variantName,
          modifiers: i.modifiers.map((m) => m.name),
          note: i.note,
        })),
      };
      for (const pr of wanted) {
        await enqueuePrintJob(tx, {
          organizationId: event.organizationId,
          branchId: event.branchId,
          printerId: pr.id,
          kind: "ticket",
          subjectId: ticketId,
          document: ticketDocument(data),
        });
      }
    },
  });
}
