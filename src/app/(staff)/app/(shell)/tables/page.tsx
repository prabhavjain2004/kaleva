import type { Metadata } from "next";
import { CalendarClock, Download, LayoutGrid, Printer, QrCode, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActionForm, TextField } from "@/components/shared/action-form";
import { EmptyState } from "@/components/shared/state-panels";
import { NoAccess, PageHeader } from "@/components/shared/page";
import { AddTablesDialog, TableTile } from "@/components/staff/tables-ui";
import { TableBoardView } from "@/components/staff/table-board-ui";
import { ReservationsPanel } from "@/components/staff/reservations-panel";
import { can, listAssignmentsForBranch, listWaiterCandidates, requireTenantContext } from "@/modules/access";
import { getTableBoard } from "@/modules/orders";
import { listReservations, listReservedTables, listWaitlist } from "@/modules/reservations";
import { compareTableLabels, listAreas, listTables } from "@/modules/tables";
import { formatInZone, localDate } from "@/lib/time";
import { resolveActiveOutlet } from "../../active-outlet";
import {
  addTablesAction,
  createAreaAction,
  deleteAreaAction,
  revokeQrAction,
  rotateQrAction,
  setTableWaiterAction,
  updateTableAction,
} from "./actions";
import {
  addWaitlistEntryAction,
  createReservationAction,
  markWaitlistLeftAction,
  seatReservationAction,
  seatWaitlistEntryAction,
  setReservationStatusAction,
  updateReservationAction,
} from "./reservations/actions";

export const metadata: Metadata = { title: "Tables & Floor" };
export const dynamic = "force-dynamic";

export default async function TablesPage() {
  const ctx = await requireTenantContext();
  const { active, outlets } = await resolveActiveOutlet(ctx);
  if (!active) return <NoAccess area="Tables" />;

  const canViewTables = can(ctx, "tables.view", { branchId: active.id });
  const canViewSessions = can(ctx, "sessions.view", { branchId: active.id });
  if (!canViewTables && !canViewSessions) return <NoAccess area="Tables" />;

  const canManage = can(ctx, "tables.manage", { branchId: active.id });
  const canQr = can(ctx, "qr.manage", { branchId: active.id });
  const canTransfer = can(ctx, "sessions.transfer", { branchId: active.id });
  const canClose = can(ctx, "sessions.close", { branchId: active.id });
  const canUnlock = can(ctx, "sessions.unlock_ordering", { branchId: active.id });
  const canCreateOrder = can(ctx, "orders.create", { branchId: active.id });

  const canViewReservations = can(ctx, "reservations.view", { branchId: active.id });
  const canManageReservations = can(ctx, "reservations.manage", { branchId: active.id });
  const today = localDate(new Date(), active.timezone);

  const [areas, tables, boardItems, assignments, waiterChoices, bookings, waitlist, reservedNow] = await Promise.all([
    listAreas(ctx, active.id),
    listTables(ctx, active.id),
    canViewSessions || canViewTables ? getTableBoard(ctx, active.id) : Promise.resolve([]),
    listAssignmentsForBranch(ctx, active.id),
    canManage ? listWaiterCandidates(ctx, active.id) : Promise.resolve(null),
    canViewReservations ? listReservations(ctx, active.id, today) : Promise.resolve([]),
    canViewReservations ? listWaitlist(ctx, active.id) : Promise.resolve([]),
    canViewReservations ? listReservedTables(ctx, active.id) : Promise.resolve([]),
  ]);
  // The nearest booking for each table that has one starting soon, for the Reserved mark on the floor.
  const reservedByTable: Record<string, string> = {};
  for (const r of reservedNow) {
    reservedByTable[r.tableId] ??= `${formatInZone(new Date(r.startsAt), active.timezone, { hour: "numeric", minute: "2-digit" })} · ${r.guestName}`;
  }
  const waiterByTable = new Map(assignments.map((a) => [a.tableId, a]));

  const areaChoices = areas.map((a) => ({ id: a.id, name: a.name }));
  const groups = [
    ...areas.map((a) => ({ id: a.id, name: a.name, tables: tables.filter((t) => t.areaId === a.id) })),
    {
      id: "none",
      name: areas.length > 0 ? "No area" : "",
      tables: tables.filter((t) => !t.areaId || !areas.some((a) => a.id === t.areaId)),
    },
  ]
    .filter((g) => g.tables.length > 0 || g.id !== "none")
    // Read top to bottom as Table 1, 2, 3...: the group holding the lowest-numbered table goes first. Empty areas go last.
    .sort((a, b) => {
      const first = (g: { tables: typeof tables }) => g.tables[0]?.label;
      const fa = first(a);
      const fb = first(b);
      if (fa === undefined || fb === undefined) return fa === fb ? 0 : fa === undefined ? 1 : -1;
      return compareTableLabels(fa, fb);
    });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tables & Floor"
        description={
          outlets.length > 1
            ? `Live floor and QR setup at ${active.name}.`
            : "Your tables, live floor status, and guest QR codes."
        }
        actions={
          <>
            {canQr && tables.length > 0 ? (
              <>
                <Button asChild variant="outline">
                  <a href="/app/tables/print" target="_blank" rel="noreferrer">
                    <Printer aria-hidden="true" />
                    Print QR codes
                  </a>
                </Button>
                <Button asChild variant="outline">
                  <a href={`/app/tables/qr-zip?branchId=${active.id}`}>
                    <Download aria-hidden="true" />
                    Download all
                  </a>
                </Button>
              </>
            ) : null}
            {canManage ? (
              <AddTablesDialog action={addTablesAction} branchId={active.id} areas={areaChoices} />
            ) : null}
          </>
        }
      />

      <Tabs defaultValue="floor" className="flex flex-col gap-4">
        <TabsList>
          <TabsTrigger value="floor" className="gap-2">
            <LayoutGrid className="size-4" />
            <span>Floor View ({boardItems.length})</span>
          </TabsTrigger>
          <TabsTrigger value="setup" className="gap-2">
            <QrCode className="size-4" />
            <span>QR & Table Setup ({tables.length})</span>
          </TabsTrigger>
          {canViewReservations ? (
            <TabsTrigger value="reservations" className="gap-2">
              <CalendarClock className="size-4" />
              <span>Reservations ({bookings.length + waitlist.length})</span>
            </TabsTrigger>
          ) : null}
        </TabsList>

        {/* Tab 1: Live Floor Board */}
        <TabsContent value="floor">
          {boardItems.length === 0 ? (
            <Card>
              <EmptyState
                icon={Table2}
                title="No tables on the floor"
                body="Add tables in the QR & Table Setup tab to see them on your floor plan."
              />
            </Card>
          ) : (
            <TableBoardView
              branchId={active.id}
              waiterByTable={Object.fromEntries(assignments.map((a) => [a.tableId, a.waiterName]))}
              tables={boardItems}
              canTransfer={canTransfer}
              canClose={canClose}
              canUnlock={canUnlock}
              canCreateOrder={canCreateOrder}
              canClean={canViewSessions}
              reservedByTable={reservedByTable}
            />
          )}
        </TabsContent>

        {/* Tab 3: Bookings and the waitlist (issue #81) */}
        {canViewReservations ? (
          <TabsContent value="reservations">
            <ReservationsPanel
              branchId={active.id}
              timezone={active.timezone}
              date={today}
              reservations={bookings}
              waitlist={waitlist}
              tables={tables.filter((t) => t.status === "enabled").map((t) => ({ id: t.id, label: t.label, seats: t.seats }))}
              canManage={canManageReservations}
              actions={{
                create: createReservationAction,
                update: updateReservationAction,
                setStatus: setReservationStatusAction,
                seat: seatReservationAction,
                addWaitlist: addWaitlistEntryAction,
                seatWaitlist: seatWaitlistEntryAction,
                leaveWaitlist: markWaitlistLeftAction,
              }}
            />
          </TabsContent>
        ) : null}

        {/* Tab 2: QR & Table Setup */}
        <TabsContent value="setup" className="flex flex-col gap-6">
          {tables.length === 0 ? (
            <Card>
              <EmptyState
                icon={Table2}
                title="No tables yet"
                body="Add your tables and we will make a QR code for each. Guests scan the code to see the menu and order."
              />
            </Card>
          ) : (
            groups.map((g) => (
              <section key={g.id} className="flex flex-col gap-3" aria-label={g.name || "Tables"}>
                {g.name ? (
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold">{g.name}</h2>
                    {canManage && g.id !== "none" ? (
                      <ActionForm
                        action={deleteAreaAction}
                        submit="Remove area"
                        pending="Removing"
                        submitVariant="outline"
                        className="items-end"
                      >
                        <input type="hidden" name="areaId" value={g.id} />
                      </ActionForm>
                    ) : null}
                  </div>
                ) : null}
                {g.tables.length === 0 ? (
                  <p className="text-text-muted">No tables in this area yet.</p>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {g.tables.map((t) => (
                      <TableTile
                        key={t.id}
                        table={{
                          id: t.id,
                          label: t.label,
                          seats: t.seats,
                          areaId: t.areaId,
                          status: t.status,
                          hasLiveQr: t.hasLiveQr,
                        }}
                        areas={areaChoices}
                        editAction={updateTableAction}
                        rotateAction={rotateQrAction}
                        revokeAction={revokeQrAction}
                        {...(waiterChoices
                          ? {
                              waiters: waiterChoices,
                              waiterAction: setTableWaiterAction,
                              assignedWaiterId: waiterByTable.get(t.id)?.userId ?? null,
                            }
                          : {})}
                      />
                    ))}
                  </ul>
                )}
              </section>
            ))
          )}

          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle>Areas</CardTitle>
                <CardDescription>
                  Group tables by where they are, such as Indoor, Rooftop or Garden. Areas are optional.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ActionForm action={createAreaAction} submit="Add area" pending="Adding">
                  <input type="hidden" name="branchId" value={active.id} />
                  <TextField name="name" label="New area" placeholder="Indoor" required className="max-w-sm" />
                </ActionForm>
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
