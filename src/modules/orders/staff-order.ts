import { and, eq, ne } from "drizzle-orm";
import { assertPosAllowed } from "@/modules/subscriptions";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { assertIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { businessDate } from "@/lib/time";
import { can, forTenant, type TenantContext } from "@/modules/access";
import { audit } from "@/modules/audit";
import { loadEffectiveMenu } from "@/modules/menu";
import { priceCart, type PricingSettings } from "@/modules/pricing";
import { loadPublicMenu, type PublicMenu } from "@/modules/publicsite";
import { compareTableLabels, ensureServicePoint } from "@/modules/tables";
import { areas, tables } from "@/modules/tables/schema";
import { loadServiceCharge } from "@/modules/taxes";
import { assertBranchVisible, getBranchDetails, getBranchSettingsValues } from "@/modules/tenancy";
import { insertOrder } from "./create-order";
import { newParticipantToken, encryptPhone, participantTokenHash, phoneLookupHash } from "./participants";
import { normalizeIndianPhone, PHONE_ERROR } from "./phone";
import { sessionParticipants, tableSessions } from "./schema";
import { priceUnderSessionTerms } from "./session-pricing";
import { staffOrderSchema, type ServiceType } from "./staff-order-input";
import { STAFF_ORDER_NAME } from "./service-point";
import { getOrCreateOpenSession, openSoloSession, type LiveSession } from "./sessions";

/**
 * Orders placed by staff (the "New order" screen). A member of staff builds the order from the outlet's real menu for a table,
 * for a walk-up guest or for takeaway. It goes through the same pricing and the same order storage as a guest's order, but the
 * staff member is the confirmation, so it reaches the kitchen straight away. A table order joins the table's open session, so
 * it is on the same bill as the guests' own orders. A walk-up or takeaway order gets a session of its own.
 */
export type StaffOrderResult = {
  orderId: string;
  /** The table's or the guest's session, so the screen can go straight to its bill. */
  sessionId: string;
  orderNumber: number;
  /** The small number to call out for a walk-up or takeaway order. Null for a table order. */
  tokenNumber: number | null;
  totalPaise: number;
  serviceType: ServiceType;
  /** "Table 4", "Walk-up" or "Takeaway". */
  placeLabel: string;
  guestName: string | null;
};

function requireOrderCreate(ctx: TenantContext, branchId: string): void {
  if (!can(ctx, "orders.create", { branchId })) {
    throw AppError.forbidden(
      "You do not have access to place orders. Ask an Admin to update your access level.",
    );
  }
}

/** The participant a staff-placed order is recorded against: one per name per session, with a number only if staff typed one. */
async function staffParticipant(
  tx: Parameters<Parameters<typeof forTenant>[1]>[0],
  at: { organizationId: string; branchId: string; sessionId: string; name: string; phone: string | null },
): Promise<string> {
  const phoneHash = at.phone ? phoneLookupHash(at.phone) : "none";
  const [known] = await tx
    .select({ id: sessionParticipants.id })
    .from(sessionParticipants)
    .where(
      and(
        eq(sessionParticipants.tableSessionId, at.sessionId),
        eq(sessionParticipants.displayName, at.name),
        eq(sessionParticipants.phoneHash, phoneHash),
      ),
    )
    .limit(1);
  if (known) return known.id;
  const [created] = await tx
    .insert(sessionParticipants)
    .values({
      organizationId: at.organizationId,
      branchId: at.branchId,
      tableSessionId: at.sessionId,
      displayName: at.name,
      // A guest who was not asked for a number has none. The same empty markers are used when personal data is erased.
      phoneEncrypted: at.phone ? encryptPhone(at.phone) : "",
      phoneHash,
      // Nobody holds this token: staff orders are never tracked from a phone.
      deviceTokenHash: participantTokenHash(newParticipantToken()),
    })
    .returning({ id: sessionParticipants.id });
  if (!created) throw new Error("Participant insert returned no row");
  return created.id;
}

export const placeStaffOrder = defineService(
  "orders.placeStaffOrder",
  async (
    ctx: TenantContext,
    idempotencyKey: string,
    raw: unknown,
  ): Promise<StaffOrderResult> => {
    const key = assertIdempotencyKey(idempotencyKey);
    const parsed = staffOrderSchema.safeParse(raw);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        (fields[String(issue.path[0] ?? "order")] ??= []).push(issue.message);
      }
      throw AppError.validation(parsed.error.issues[0]?.message ?? "Check the order and try again.", fields);
    }
    const input = parsed.data;
    requireOrderCreate(ctx, input.branchId);

    let phone: string | null = null;
    if (input.guestPhone) {
      phone = normalizeIndianPhone(input.guestPhone);
      if (!phone) throw AppError.validation(PHONE_ERROR, { guestPhone: [PHONE_ERROR] });
    }
    const guestName = input.guestName ? input.guestName : null;

    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, input.branchId);
      const result = await withIdempotency(
        tx,
        {
          scope: `staff-order:${input.branchId}:${ctx.userId}`,
          key,
          request: input,
        },
        async (): Promise<StaffOrderResult> => {
          const now = new Date();
          const branch = await getBranchDetails(tx, input.branchId);
          const settings = await getBranchSettingsValues(tx, input.branchId);
          if (!branch || !settings) throw AppError.notFound("We could not find that outlet.");
          await assertPosAllowed(tx, ctx.orgId, input.branchId, "staff");

          // Where the order belongs: a real table, or the outlet's hidden walk-up or takeaway point.
          let tableId: string;
          let placeLabel: string;
          if (input.serviceType === "dine_in") {
            const [table] = await tx
              .select({ id: tables.id, label: tables.label, status: tables.status, kind: tables.kind })
              .from(tables)
              .where(and(eq(tables.id, input.tableId!), eq(tables.branchId, input.branchId)))
              .limit(1);
            if (!table || table.kind !== "table") throw AppError.notFound("We could not find that table.");
            if (table.status !== "enabled") {
              throw AppError.rule("This table is switched off. Choose another table.");
            }
            tableId = table.id;
            placeLabel = table.label;
          } else {
            const point = await ensureServicePoint(tx, {
              organizationId: ctx.orgId,
              branchId: input.branchId,
              kind: input.serviceType,
            });
            tableId = point.id;
            placeLabel = point.label;
          }

          const menu = await loadEffectiveMenu(tx, input.branchId, now);
          const charge = await loadServiceCharge(tx, input.branchId);
          // Staff are serving the person in front of them, so the opening hours and the "accept orders from phones" switch
          // do not apply. Dish schedules and sold-out dishes still do, and the server still decides every price.
          const pricing: PricingSettings = {
            timezone: branch.timezone,
            open: true,
            orderingEnabled: true,
            pricesIncludeTax: settings.pricesIncludeTax,
            serviceChargeBps: charge.enabled ? charge.rateBp : 0,
            serviceChargeTaxable: charge.taxable,
          };
          const cart = {
            lines: input.cart.lines.map((l) => ({
              itemId: l.itemId,
              variantId: l.variantId,
              quantity: l.quantity,
              modifierIds: l.modifierIds ?? [],
              ...(l.note?.trim() ? { note: l.note.trim() } : {}),
            })),
          };
          const priced = priceCart(cart, menu, pricing, now);
          if (!priced.ok) {
            throw new AppError(
              "rule_violation",
              priced.issues[0]?.message ?? "Some items in this order need attention.",
              { details: { reason: "cart_issues", issues: priced.issues } },
            );
          }

          let session: LiveSession;
          if (input.serviceType === "dine_in") {
            session = await getOrCreateOpenSession(tx, {
              organizationId: ctx.orgId,
              branchId: input.branchId,
              tableId,
              isTest: false,
            });
            // A leftover test session is cleared so a real order never lands in it.
            if (session.isTest) {
              await tx
                .update(tableSessions)
                .set({
                  status: "closed",
                  closeReason: "staff_closed",
                  closeNote: "Test order cleared",
                  closedAt: now,
                })
                .where(eq(tableSessions.id, session.id));
              session = await getOrCreateOpenSession(tx, {
                organizationId: ctx.orgId,
                branchId: input.branchId,
                tableId,
                isTest: false,
              });
            }
            if (session.status === "bill_requested") {
              throw AppError.rule(
                "The bill has been asked for at this table. Unlock ordering on the Tables screen first, then add the order.",
                { details: { reason: "bill_requested" } },
              );
            }
            if (session.status === "closed") throw AppError.conflict("This table was just settled. Try again.");
          } else {
            session = await openSoloSession(tx, {
              organizationId: ctx.orgId,
              branchId: input.branchId,
              tableId,
              isTest: false,
            });
          }

          const participantId = await staffParticipant(tx, {
            organizationId: ctx.orgId,
            branchId: input.branchId,
            sessionId: session.id,
            name: guestName ?? STAFF_ORDER_NAME,
            phone,
          });

          // A table already ordering keeps the tax and service-charge terms of its first order, so the bill matches what guests saw.
          const terms = await priceUnderSessionTerms(tx, session.id, pricing, priced, (p) =>
            priceCart(cart, menu, p, now),
          );

          const { orderId, orderNumber, tokenNumber } = await insertOrder(tx, {
            // A walk-up or takeaway guest is called by a small token; a table is found by its table.
            issueToken: input.serviceType !== "dine_in",
            organizationId: ctx.orgId,
            branchId: input.branchId,
            tableId,
            tableSessionId: session.id,
            participantId,
            isTest: false,
            now,
            businessDate: businessDate(now, branch.timezone, branch.businessDayCutoff),
            idempotencyKey: key,
            initialStatus: "confirmed",
            placedBy: { type: "staff", id: ctx.userId },
            confirmedBy: { type: "staff", id: ctx.userId },
            confirmation: {
              required: false,
              timeoutMinutes: settings.confirmationTimeoutMinutes,
            },
            pricing: terms.pricing,
            priced: terms.priced,
          });

          await audit(tx, {
            organizationId: ctx.orgId,
            branchId: input.branchId,
            actor: { type: "staff", id: ctx.userId },
            action: "order.created_by_staff",
            entity: { type: "order", id: orderId },
            after: {
              orderNumber,
              tokenNumber,
              serviceType: input.serviceType,
              place: placeLabel,
              totalPaise: terms.priced.totals.totalPaise,
            },
            requestId: ctx.requestId ?? null,
          });

          return {
            orderId,
            sessionId: session.id,
            orderNumber,
            tokenNumber,
            totalPaise: terms.priced.totals.totalPaise,
            serviceType: input.serviceType,
            placeLabel,
            guestName,
          };
        },
      );
      return result.value;
    });
  },
);

/** The menu a member of staff orders from: the same dishes, sizes and extras a guest sees, for one outlet. Needs `orders.create`. */
export const loadStaffOrderMenu = defineService(
  "orders.loadStaffOrderMenu",
  async (ctx: TenantContext, branchId: string): Promise<PublicMenu> => {
    requireOrderCreate(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      return loadPublicMenu(tx, branchId, new Date());
    });
  },
);

export type OrderableTableView = {
  id: string;
  label: string;
  areaName: string;
  seats: number;
  /** Guests are already seated or have orders open on it. */
  occupied: boolean;
  /** The bill was asked for, so a new order needs ordering unlocked first. */
  billRequested: boolean;
};

/** The tables staff can place an order for in one outlet, with whether each is in use. Needs `orders.create`. */
export const listOrderableTables = defineService(
  "orders.listOrderableTables",
  async (ctx: TenantContext, branchId: string): Promise<OrderableTableView[]> => {
    requireOrderCreate(ctx, branchId);
    return forTenant(ctx, async (tx) => {
      await assertBranchVisible(tx, branchId);
      const rows = await tx
        .select({ t: tables, areaName: areas.name })
        .from(tables)
        .leftJoin(areas, eq(areas.id, tables.areaId))
        .where(
          and(eq(tables.branchId, branchId), eq(tables.kind, "table"), eq(tables.status, "enabled")),
        );
      const live = await tx
        .select({ tableId: tableSessions.tableId, status: tableSessions.status })
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.branchId, branchId),
            ne(tableSessions.status, "closed"),
            eq(tableSessions.solo, false),
          ),
        );
      const sessionByTable = new Map(live.map((s) => [s.tableId, s.status]));
      rows.sort(
        (a, b) =>
          (a.areaName ?? "Main floor").localeCompare(b.areaName ?? "Main floor") ||
          compareTableLabels(a.t.label, b.t.label),
      );
      return rows.map(({ t, areaName }) => ({
        id: t.id,
        label: t.label,
        areaName: areaName ?? "Main floor",
        seats: t.seats,
        occupied: sessionByTable.has(t.id),
        billRequested: sessionByTable.get(t.id) === "bill_requested",
      }));
    });
  },
);
