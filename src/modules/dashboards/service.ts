import { and, asc, desc, eq, sql } from "drizzle-orm";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { can, canAdminOnly, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { dashboards, DASHBOARD_VISIBILITY, type DashboardVisibility } from "./schema";
import {
  MAX_NAME,
  normalizeWidget,
  widgetSchema,
  widgetsSchema,
  type WidgetConfig,
} from "./widgets";

/**
 * Custom dashboards (braindump A141). Whoever holds the stakeholder overview can make dashboards that only they see.
 * Admins can also make shared ones, which everyone with the overview can read but not change. A dashboard stores widget
 * choices only; what each widget shows is decided on the server, from the data the person is allowed to see, every time.
 */

const MAX_PRIVATE_PER_PERSON = 10;
const MAX_SHARED = 20;

export type DashboardView = {
  id: string;
  name: string;
  visibility: DashboardVisibility;
  /** True when the signed-in person made it. */
  mine: boolean;
  /** Shared dashboards are changed by Admins, private ones by their owner. */
  canEdit: boolean;
  widgets: WidgetConfig[];
  updatedAt: string;
};

export type DashboardInput = {
  name: string;
  visibility: DashboardVisibility;
  widgets: unknown;
};

function needOverview(ctx: TenantContext): void {
  if (ctx.kind !== "admin" && !can(ctx, "business.view")) {
    throw AppError.forbidden("You do not have access to the stakeholder overview.");
  }
}

function canEditRow(ctx: TenantContext, row: { visibility: string; ownerUserId: string }): boolean {
  return row.visibility === "shared"
    ? canAdminOnly(ctx, "dashboards.manage")
    : row.ownerUserId === ctx.userId;
}

/** Reads stored widgets defensively: a widget the catalogue no longer knows is dropped, never shown half drawn. */
function readWidgets(stored: unknown): WidgetConfig[] {
  if (!Array.isArray(stored)) return [];
  const out: WidgetConfig[] = [];
  for (const item of stored) {
    const parsed = widgetSchema.safeParse(item);
    if (parsed.success) out.push(normalizeWidget(parsed.data));
  }
  return out;
}

function toView(ctx: TenantContext, row: typeof dashboards.$inferSelect): DashboardView {
  return {
    id: row.id,
    name: row.name,
    visibility: row.visibility === "shared" ? "shared" : "private",
    mine: row.ownerUserId === ctx.userId,
    canEdit: canEditRow(ctx, row),
    widgets: readWidgets(row.widgets),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function checkInput(ctx: TenantContext, input: DashboardInput): { name: string; widgets: WidgetConfig[] } {
  const name = (input.name ?? "").trim();
  if (name.length < 1 || name.length > MAX_NAME) {
    const message = `Enter a name of 1 to ${MAX_NAME} characters.`;
    throw AppError.validation(message, { name: [message] });
  }
  if (!(DASHBOARD_VISIBILITY as readonly string[]).includes(input.visibility)) {
    throw AppError.validation("Choose who can see this dashboard.", { visibility: ["Choose who can see this dashboard."] });
  }
  if (input.visibility === "shared" && !canAdminOnly(ctx, "dashboards.manage")) {
    throw AppError.forbidden("Only an Admin can share a dashboard with the team.");
  }
  const parsed = widgetsSchema.safeParse(input.widgets);
  if (!parsed.success) throw AppError.validation("One of the widgets is not valid. Reload the page and try again.");
  const widgets = parsed.data.map(normalizeWidget);
  if (new Set(widgets.map((w) => w.id)).size !== widgets.length) {
    throw AppError.validation("Two widgets have the same id. Reload the page and try again.");
  }
  return { name, widgets };
}

/** Every dashboard the person may open: the shared ones and their own. Shared first, then newest. */
export const listDashboards = defineService(
  "dashboards.listDashboards",
  async (ctx: TenantContext): Promise<DashboardView[]> => {
    needOverview(ctx);
    return forTenant(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(dashboards)
        .where(eq(dashboards.organizationId, ctx.orgId))
        .orderBy(
          sql`case when ${dashboards.visibility} = 'shared' then 0 else 1 end`,
          asc(dashboards.name),
          desc(dashboards.createdAt),
        );
      return rows.map((r) => toView(ctx, r));
    });
  },
);

export const getDashboard = defineService(
  "dashboards.getDashboard",
  async (ctx: TenantContext, dashboardId: string): Promise<DashboardView> => {
    needOverview(ctx);
    return forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(dashboards)
        .where(and(eq(dashboards.id, dashboardId), eq(dashboards.organizationId, ctx.orgId)))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that dashboard.");
      return toView(ctx, row);
    });
  },
);

export const createDashboard = defineService(
  "dashboards.createDashboard",
  async (ctx: TenantContext, input: DashboardInput): Promise<{ id: string }> => {
    needOverview(ctx);
    const { name, widgets } = checkInput(ctx, input);
    return forTenant(ctx, async (tx) => {
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(dashboards)
        .where(
          input.visibility === "shared"
            ? eq(dashboards.visibility, "shared")
            : and(eq(dashboards.visibility, "private"), eq(dashboards.ownerUserId, ctx.userId)),
        );
      const limit = input.visibility === "shared" ? MAX_SHARED : MAX_PRIVATE_PER_PERSON;
      if ((count?.n ?? 0) >= limit) {
        throw AppError.rule(`You can keep up to ${limit} ${input.visibility === "shared" ? "shared" : "private"} dashboards. Delete one first.`);
      }
      const [row] = await tx
        .insert(dashboards)
        .values({
          organizationId: ctx.orgId,
          name,
          visibility: input.visibility,
          ownerUserId: ctx.userId,
          widgets,
        })
        .returning({ id: dashboards.id });
      if (!row) throw new Error("Insert returned no row");
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "dashboard.created",
        entity: { type: "dashboard", id: row.id },
        after: { name, visibility: input.visibility, widgets: widgets.length },
        requestId: ctx.requestId ?? null,
      });
      return { id: row.id };
    });
  },
);

export const updateDashboard = defineService(
  "dashboards.updateDashboard",
  async (ctx: TenantContext, dashboardId: string, input: DashboardInput): Promise<{ id: string }> => {
    needOverview(ctx);
    const { name, widgets } = checkInput(ctx, input);
    return forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(dashboards)
        .where(and(eq(dashboards.id, dashboardId), eq(dashboards.organizationId, ctx.orgId)))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that dashboard.");
      if (!canEditRow(ctx, row)) throw AppError.forbidden("You cannot change this dashboard.");
      // A dashboard keeps its audience: a private one is not quietly shared, and a shared one is not quietly hidden.
      if (row.visibility !== input.visibility) {
        throw AppError.rule("Who can see a dashboard cannot be changed. Make a new one instead.");
      }
      await tx
        .update(dashboards)
        .set({ name, widgets })
        .where(and(eq(dashboards.id, dashboardId), eq(dashboards.organizationId, ctx.orgId)));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "dashboard.updated",
        entity: { type: "dashboard", id: dashboardId },
        before: { name: row.name, widgets: readWidgets(row.widgets).length },
        after: { name, widgets: widgets.length },
        requestId: ctx.requestId ?? null,
      });
      return { id: dashboardId };
    });
  },
);

export const deleteDashboard = defineService(
  "dashboards.deleteDashboard",
  async (ctx: TenantContext, dashboardId: string): Promise<void> => {
    needOverview(ctx);
    await forTenant(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(dashboards)
        .where(and(eq(dashboards.id, dashboardId), eq(dashboards.organizationId, ctx.orgId)))
        .limit(1);
      if (!row) throw AppError.notFound("We could not find that dashboard.");
      if (!canEditRow(ctx, row)) throw AppError.forbidden("You cannot delete this dashboard.");
      await tx
        .delete(dashboards)
        .where(and(eq(dashboards.id, dashboardId), eq(dashboards.organizationId, ctx.orgId)));
      await audit(tx, {
        organizationId: ctx.orgId,
        actor: { type: "staff", id: ctx.userId },
        action: "dashboard.deleted",
        entity: { type: "dashboard", id: dashboardId },
        before: { name: row.name, visibility: row.visibility },
        requestId: ctx.requestId ?? null,
      });
    });
  },
);
