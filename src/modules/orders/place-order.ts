import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Tx } from "@/lib/db";
import { forVerifiedTable } from "@/lib/db/scope";
import { AppError } from "@/lib/errors";
import { defineService } from "@/lib/http/pipeline";
import { assertIdempotencyKey, withIdempotency } from "@/lib/idempotency";
import { logger } from "@/lib/observability/logger";
import { emitEvent } from "@/lib/outbox";
import { businessDate } from "@/lib/time";
import { customerSignInEnabled, rememberCustomerPhone, type CustomerIdentity } from "@/modules/identity";
import { loadEffectiveMenu } from "@/modules/menu";
import { priceCart, type PricingSettings } from "@/modules/pricing";
import { loadServiceCharge } from "@/modules/taxes";
import { readTableRow } from "@/modules/tables";
import { getBranchDetails, getBranchSettingsValues, isBranchOpen } from "@/modules/tenancy";
import {
  decryptPhone,
  encryptPhone,
  isParticipantToken,
  participantTokenFor,
  participantTokenHash,
  phoneLookupHash,
} from "./participants";
import { customerSchema, displayNameFrom, phoneOnlySchema } from "./phone";
import {
  branchCounters,
  orderLines,
  orderStatusHistory,
  orders,
  sessionParticipants,
  tableSessions,
} from "./schema";
import {
  assertAcceptsOrders,
  findParticipant,
  getOrCreateOpenSession,
  type LiveSession,
} from "./sessions";
import type { TableContext } from "./table-context";
import { createTicketsForOrder } from "./tickets";
import { toOrderView, type OrderView } from "./views";

/**
 * Placing an order (Tech_4.7.2). One transaction does everything or nothing: it checks the table, prices the cart from the
 * outlet's real menu, finds or opens the table's session, finds or creates the participant, gives the order a short number,
 * stores the order and its lines as they were, writes the first status, queues the events and remembers the request key so
 * a retry returns the same order. The cart's own prices are never used (HLD_3.6.1).
 */
const cartLineSchema = z.object({
  itemId: z.string().max(64),
  variantId: z.string().max(64),
  quantity: z.number(),
  modifierIds: z.array(z.string().max(64)).max(40).optional(),
  note: z.string().max(1000).optional(),
  expectedUnitPaise: z.number().optional(),
});

export const placeOrderSchema = z.object({
  cart: z.object({ lines: z.array(cartLineSchema).max(60) }),
  /** Name and phone, needed with the first order of a visit only. */
  customer: z.unknown().optional(),
});
export type PlaceOrderInput = z.input<typeof placeOrderSchema>;

export type PlaceOrderResult = {
  order: OrderView;
  /** True when this request created the participant, so the caller sets the participant cookie. */
  newParticipant: boolean;
  participantName: string;
};

/** The next short order number for an outlet and business day. Numbers restart each day (Tech_4.7.3). */
async function nextOrderNumber(
  tx: Tx,
  organizationId: string,
  branchId: string,
  date: string,
): Promise<number> {
  const [row] = await tx
    .insert(branchCounters)
    .values({ organizationId, branchId, businessDate: date, lastNumber: 1 })
    .onConflictDoUpdate({
      target: [branchCounters.branchId, branchCounters.businessDate],
      set: { lastNumber: sql`${branchCounters.lastNumber} + 1` },
    })
    .returning({ n: branchCounters.lastNumber });
  if (!row) throw new Error("Order counter returned no row");
  return row.n;
}

function customerRequired(message: string, fields: Record<string, string[]> = {}): AppError {
  return new AppError("validation_failed", message, {
    fields: { customer: [message], ...fields },
    details: { reason: "customer_required" },
  });
}

function signInRequired(): AppError {
  return new AppError("unauthenticated", "Sign in with Google to place your order.", {
    details: { reason: "sign_in_required" },
  });
}

/** The number a returning customer gave last time, or null (also null if it can no longer be read). */
function rememberedPhone(identity: CustomerIdentity): string | null {
  if (!identity.phoneEncrypted) return null;
  try {
    return decryptPhone(identity.phoneEncrypted);
  } catch {
    return null;
  }
}

/** Name and number from the typed form, the way ordering worked before Google sign-in was switched on. */
function guestFromForm(customerInput: unknown): { name: string; phone: string } {
  if (customerInput === undefined || customerInput === null) {
    throw customerRequired("Add your name and mobile number to place your order.");
  }
  const customer = customerSchema.safeParse(customerInput);
  if (!customer.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of customer.error.issues) {
      (fields[String(issue.path[0] ?? "customer")] ??= []).push(issue.message);
    }
    throw new AppError("validation_failed", customer.error.issues[0]?.message ?? "Check your details.", {
      fields,
      details: { reason: "customer_required" },
    });
  }
  return customer.data;
}

/**
 * Name from the Google account, number typed once and then remembered. A person who has not signed in is sent to sign in first,
 * and a number is only asked for when none is known yet.
 */
function guestFromGoogle(
  identity: CustomerIdentity | null,
  customerInput: unknown,
): { name: string; phone: string } {
  if (!identity) throw signInRequired();
  let phone: string | null = null;
  if (customerInput !== undefined && customerInput !== null) {
    const typed = phoneOnlySchema.safeParse(customerInput);
    if (!typed.success) {
      throw new AppError("validation_failed", typed.error.issues[0]?.message ?? "Check your number.", {
        fields: { phone: [typed.error.issues[0]?.message ?? "Check your number."] },
        details: { reason: "customer_required" },
      });
    }
    phone = typed.data.phone;
  } else {
    phone = rememberedPhone(identity);
  }
  if (!phone) throw customerRequired("Add your mobile number to place your order.");
  return { name: displayNameFrom(identity.name, identity.email), phone };
}

export const placeOrder = defineService(
  "orders.placeOrder",
  async (
    table: TableContext,
    participantToken: string | null,
    idempotencyKey: string,
    raw: unknown,
    identity: CustomerIdentity | null = null,
  ): Promise<PlaceOrderResult> => {
    const key = assertIdempotencyKey(idempotencyKey);
    const viaGoogle = customerSignInEnabled();
    const parsed = placeOrderSchema.safeParse(raw);
    if (!parsed.success)
      throw AppError.validation("We could not read your order. Check it and try again.");
    const input = parsed.data;
    if (input.cart.lines.length === 0) throw AppError.validation("Your order is empty.");

    const outcome = await forVerifiedTable(table.organizationId, table.branchId, async (tx) => {
      const result = await withIdempotency(
        tx,
        {
          scope: `order:${table.tableId}`,
          key,
          // The participant token is not part of the request: a retry after the cookie was set must still replay.
          request: { cart: input.cart, customer: input.customer ?? null },
        },
        async () => {
          const now = new Date();
          const tableRow = await readTableRow(tx, table.tableId);
          if (!tableRow || tableRow.branchId !== table.branchId) {
            throw AppError.rule("This table is not taking orders. Please ask a member of staff.");
          }
          if (tableRow.status !== "enabled") {
            throw AppError.rule("This table is not taking orders. Please ask a member of staff.");
          }

          const branch = await getBranchDetails(tx, table.branchId);
          const settings = await getBranchSettingsValues(tx, table.branchId);
          if (!branch || !settings) throw AppError.notFound("We could not find that restaurant.");
          const open = await isBranchOpen(tx, table.branchId, branch.timezone, now);
          const menu = await loadEffectiveMenu(tx, table.branchId, now);
          const charge = await loadServiceCharge(tx, table.branchId);

          const pricingSettings: PricingSettings = {
            timezone: branch.timezone,
            open,
            orderingEnabled: settings.orderingEnabled,
            tableEnabled: true,
            pricesIncludeTax: settings.pricesIncludeTax,
            serviceChargeBps: charge.enabled ? charge.rateBp : 0,
            serviceChargeTaxable: charge.taxable,
          };
          const priced = priceCart(input.cart, menu, pricingSettings, now);
          if (!priced.ok) {
            throw new AppError(
              "rule_violation",
              priced.issues[0]?.message ?? "Some items in your order need attention.",
              {
                details: { reason: "cart_issues", issues: priced.issues },
              },
            );
          }

          // Who is ordering, and in which session.
          let session: LiveSession | null = null;
          let participantId: string | null = null;
          let participantName = "";
          let newParticipant = false;
          if (participantToken && isParticipantToken(participantToken)) {
            const known = await findParticipant(tx, table.tableId, participantToken);
            if (known) {
              session = {
                id: known.sessionId,
                status: known.sessionStatus,
                created: false,
                isTest: table.test,
              };
              participantId = known.participantId;
              participantName = known.displayName;
            }
          }
          if (!participantId) {
            // The first order of a visit needs a Google sign-in and a number (UX_4.5.1). Without Google configured it
            // falls back to a typed name and number.
            const guest = viaGoogle
              ? guestFromGoogle(identity, input.customer)
              : guestFromForm(input.customer);
            session = await getOrCreateOpenSession(tx, {
              organizationId: table.organizationId,
              branchId: table.branchId,
              tableId: table.tableId,
              isTest: table.test,
            });
            // A real guest never joins a leftover test session; a test order never joins real guests.
            if (session.isTest !== table.test) {
              if (table.test) {
                throw AppError.rule(
                  "This table has guests right now. Use a free table for your test order.",
                );
              }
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
                organizationId: table.organizationId,
                branchId: table.branchId,
                tableId: table.tableId,
                isTest: false,
              });
            }
            assertAcceptsOrders(session.status);
            const token = participantTokenFor(key, table.tableId);
            const [participant] = await tx
              .insert(sessionParticipants)
              .values({
                organizationId: table.organizationId,
                branchId: table.branchId,
                tableSessionId: session.id,
                displayName: guest.name,
                phoneEncrypted: encryptPhone(guest.phone),
                phoneHash: phoneLookupHash(guest.phone),
                deviceTokenHash: participantTokenHash(token),
                customerUserId: viaGoogle ? (identity?.id ?? null) : null,
              })
              .returning({ id: sessionParticipants.id });
            if (!participant) throw new Error("Participant insert returned no row");
            participantId = participant.id;
            participantName = guest.name;
            newParticipant = true;
          } else if (session) {
            assertAcceptsOrders(session.status);
            await tx
              .update(sessionParticipants)
              .set({ lastSeenAt: now })
              .where(eq(sessionParticipants.id, participantId));
          }
          if (!session || !participantId) throw new Error("No session for the order");

          const date = businessDate(now, branch.timezone, branch.businessDayCutoff);
          const number = await nextOrderNumber(tx, table.organizationId, table.branchId, date);
          const initialStatus = settings.orderConfirmationRequired
            ? "pending_confirmation"
            : "confirmed";

          const [order] = await tx
            .insert(orders)
            .values({
              organizationId: table.organizationId,
              branchId: table.branchId,
              tableSessionId: session.id,
              tableId: table.tableId,
              participantId,
              orderNumber: number,
              businessDate: date,
              status: initialStatus,
              statusChangedAt: now,
              confirmationRequired: settings.orderConfirmationRequired,
              confirmationTimeoutMinutes: settings.confirmationTimeoutMinutes,
              pricesIncludeTax: settings.pricesIncludeTax,
              serviceChargeBps: pricingSettings.serviceChargeBps,
              serviceChargeTaxable: pricingSettings.serviceChargeTaxable,
              subtotalPaise: priced.totals.subtotalPaise,
              serviceChargePaise: priced.totals.serviceChargePaise,
              taxPaise: priced.totals.taxPaise,
              roundOffPaise: priced.totals.roundOffPaise,
              totalPaise: priced.totals.totalPaise,
              idempotencyKey: key,
              isTest: table.test,
              placedAt: now,
            })
            .returning({ id: orders.id });
          if (!order) throw new Error("Order insert returned no row");

          const insertedLines = await tx
            .insert(orderLines)
            .values(
              priced.lines.map((l, index) => ({
                organizationId: table.organizationId,
                branchId: table.branchId,
                orderId: order.id,
                lineNo: index + 1,
                itemId: l.itemId,
                itemName: l.itemName,
                variantId: l.variantId,
                variantName: l.variantName,
                dietaryMark: l.dietaryMark,
                stationKey: l.stationKey,
                unitPricePaise: l.unitPricePaise,
                modifiers: l.modifiers.map((m) => ({
                  id: m.id,
                  name: m.name,
                  pricePaise: m.pricePaise,
                })),
                unitTotalPaise: l.unitTotalPaise,
                quantity: l.quantity,
                note: l.note,
                lineAmountPaise: l.lineAmountPaise,
                taxRateBps: l.taxRateBps,
                taxPaise: l.taxPaise,
                taxIncluded: l.taxIncluded,
                serviceChargeSharePaise: l.serviceChargeSharePaise,
              })),
            )
            .returning();

          if (initialStatus === "confirmed") {
            await createTicketsForOrder(
              tx,
              {
                id: order.id,
                organizationId: table.organizationId,
                branchId: table.branchId,
                orderNumber: number,
                tableId: table.tableId,
                isTest: table.test,
              },
              insertedLines.map((l) => ({
                id: l.id,
                stationKey: l.stationKey,
                itemName: l.itemName,
                variantName: l.variantName,
                dietaryMark: l.dietaryMark,
                quantity: l.quantity,
                modifiers: l.modifiers,
                note: l.note,
              })),
            );
          }

          const history = [
            {
              organizationId: table.organizationId,
              branchId: table.branchId,
              orderId: order.id,
              fromStatus: null,
              toStatus: "pending_confirmation",
              actorType: "customer",
              actorId: participantId,
              occurredAt: now,
            },
            ...(initialStatus === "confirmed"
              ? [
                  {
                    organizationId: table.organizationId,
                    branchId: table.branchId,
                    orderId: order.id,
                    fromStatus: "pending_confirmation",
                    toStatus: "confirmed",
                    actorType: "system",
                    actorId: "auto_accept",
                    occurredAt: now,
                  },
                ]
              : []),
          ];
          await tx.insert(orderStatusHistory).values(history);

          const payload = {
            orderId: order.id,
            orderNumber: number,
            tableId: table.tableId,
            sessionId: session.id,
            isTest: table.test,
          };
          await emitEvent(tx, {
            organizationId: table.organizationId,
            branchId: table.branchId,
            type: "order.created",
            aggregateType: "order",
            aggregateId: order.id,
            payload,
          });
          if (initialStatus === "confirmed") {
            await emitEvent(tx, {
              organizationId: table.organizationId,
              branchId: table.branchId,
              type: "order.confirmed",
              aggregateType: "order",
              aggregateId: order.id,
              payload: { ...payload, by: "auto_accept" },
            });
          }
          return { orderId: order.id, participantId, participantName, newParticipant };
        },
      );

      // Rebuild the view from what was stored, so a replay and a first run answer in exactly the same way.
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, result.value.orderId))
        .limit(1);
      if (!order) throw new Error("Order vanished");
      const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, order.id));
      return {
        order: toOrderView(order, lines, { name: result.value.participantName, mine: true }),
        newParticipant: result.value.newParticipant,
        participantName: result.value.participantName,
      };
    });
    // A number the customer typed is remembered (encrypted, unverified) so the next visit does not ask again.
    if (viaGoogle && identity && outcome.newParticipant) {
      const typed = phoneOnlySchema.safeParse(input.customer);
      if (typed.success && typed.data.phone !== rememberedPhone(identity)) {
        await rememberCustomerPhone(identity.id, encryptPhone(typed.data.phone)).catch(
          (error: unknown) =>
            logger.warn("customer phone could not be remembered", {
              error: error instanceof Error ? error.message : "unknown",
            }),
        );
      }
    }
    return outcome;
  },
  { tenantScoped: true },
);
