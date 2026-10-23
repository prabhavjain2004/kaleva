import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { branchId, id, organizationId, timestamps } from "../../lib/db/columns";
import { branchPolicies, platformReadPolicies } from "../../lib/db/rls";
import { branches, organizations } from "../tenancy/schema";

/**
 * Printers and the print queue (Tech_9.5, PRD_9.5, UX_9.5). Printing is optional: the on-screen
 * kitchen workflow is complete without it. A job waits in the queue until a printer picks it up,
 * so an offline printer never delays an order. Browser printing needs no setup; a kitchen printer
 * reaches the queue through a small local bridge that signs in with an API key (ADR 0002).
 */
export const PRINTER_KINDS = ["browser", "bridge"] as const;
export type PrinterKind = (typeof PRINTER_KINDS)[number];

export const printers = pgTable(
  "printers",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    /** The kitchen counter whose tickets it prints. Empty means receipts only. */
    stationId: uuid("station_id"),
    paperWidthMm: integer("paper_width_mm").notNull().default(80),
    /** Print kitchen tickets here as soon as an order is confirmed. */
    autoPrintTickets: boolean("auto_print_tickets").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    unique("printers_id_org_uq").on(t.id, t.organizationId),
    foreignKey({
      name: "printers_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    index("printers_branch_idx").on(t.branchId),
    check("printers_kind_chk", sql`${t.kind} in ('browser', 'bridge')`),
    check("printers_width_chk", sql`${t.paperWidthMm} in (58, 80)`),
    ...branchPolicies("printers"),
    ...platformReadPolicies("printers"),
  ],
);

export const PRINT_KINDS = ["ticket", "receipt", "test"] as const;
export type PrintKind = (typeof PRINT_KINDS)[number];
export const PRINT_STATUSES = ["queued", "printed", "failed"] as const;
export type PrintStatus = (typeof PRINT_STATUSES)[number];

export const printJobs = pgTable(
  "print_jobs",
  {
    id: id(),
    organizationId: organizationId().references(() => organizations.id, { onDelete: "cascade" }),
    branchId: branchId(),
    printerId: uuid("printer_id"),
    kind: text("kind").notNull(),
    /** What it is about, such as the ticket or bill id, so the same thing is not queued twice. */
    subjectId: text("subject_id"),
    status: text("status").notNull().default("queued"),
    /** The lines to print, already laid out as plain text with a few styles. */
    document: jsonb("document").$type<PrintDocument>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    printedAt: timestamp("printed_at", { withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    foreignKey({
      name: "print_jobs_branch_org_fk",
      columns: [t.branchId, t.organizationId],
      foreignColumns: [branches.id, branches.organizationId],
    }).onDelete("cascade"),
    foreignKey({
      name: "print_jobs_printer_org_fk",
      columns: [t.printerId, t.organizationId],
      foreignColumns: [printers.id, printers.organizationId],
    }).onDelete("set null"),
    index("print_jobs_queue_idx").on(t.branchId, t.status, t.createdAt),
    unique("print_jobs_subject_uq").on(t.printerId, t.kind, t.subjectId),
    check("print_jobs_kind_chk", sql`${t.kind} in ('ticket', 'receipt', 'test')`),
    check("print_jobs_status_chk", sql`${t.status} in ('queued', 'printed', 'failed')`),
    ...branchPolicies("print_jobs"),
    ...platformReadPolicies("print_jobs"),
  ],
);

export type PrintLine = {
  text: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
  /** Double height and width, for a table name or a ticket number. */
  large?: boolean;
};
export type PrintDocument = { title: string; lines: PrintLine[] };
