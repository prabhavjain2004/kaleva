import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withScope } from "@/lib/db/scope";
import { addDays, localDate, zonedParts } from "@/lib/time";
import { getTableBoard } from "@/modules/orders";
import {
  addWaitlistEntry,
  createReservation,
  listReservations,
  listReservedTables,
  listWaitlist,
  markWaitlistLeft,
  seatReservation,
  seatWaitlistEntry,
  setReservationStatus,
  updateReservation,
  reservations,
  type BookingInput,
} from "@/modules/reservations";
import { createTable } from "@/modules/tables";
import { makeTenant, type Tenant } from "../support/fixtures";
import { withTestDatabase } from "../support/harness";

/** Bookings and the waitlist, entered by staff (issue #81). */
const harness = withTestDatabase();
const ZONE = "Asia/Kolkata";
let A: Tenant;
let B: Tenant;
let big: string;
let small: string;

const day = (ahead: number) => addDays(localDate(new Date(), ZONE), ahead);

function booking(over: Partial<BookingInput> = {}): BookingInput {
  return {
    guestName: "Asha Rao",
    phone: "98765 43210",
    partySize: 2,
    date: day(5),
    time: "19:00",
    tableId: big,
    ...over,
  };
}

async function board(tableId: string) {
  return (await getTableBoard(A.ownerCtx, A.branchId)).find((b) => b.tableId === tableId)!;
}

describe("bookings and the waitlist (issue #81)", () => {
  it("sets up two restaurants and two tables", async () => {
    harness.db();
    A = await makeTenant("book-a");
    B = await makeTenant("book-b");
    big = (await createTable(A.ownerCtx, A.branchId, { label: "R-01", seats: 4 })).id;
    small = (await createTable(A.ownerCtx, A.branchId, { label: "R-02", seats: 2 })).id;
  });

  it("adds a booking, lists it for its day with the table, and keeps the phone encrypted", async () => {
    const made = await createReservation(A.ownerCtx, A.branchId, booking());
    expect(made).toMatchObject({ guestName: "Asha Rao", partySize: 2, status: "booked", tableLabel: "R-01" });
    const listed = await listReservations(A.ownerCtx, A.branchId, day(5));
    expect(listed.map((r) => r.id)).toContain(made.id);
    expect((await listReservations(A.ownerCtx, A.branchId, day(6))).map((r) => r.id)).not.toContain(made.id);

    const [row] = await withScope({ orgId: A.orgId, branchIds: [A.branchId] }, (tx) =>
      tx.select().from(reservations).where(eq(reservations.id, made.id)),
    );
    expect(row!.phone).not.toContain("9876543210");
    expect(row!.phoneLast4).toBe("3210");
  });

  it("refuses an overlapping booking for the same table, but not an adjacent one or another table", async () => {
    // R-01 is booked 19:00 to 20:30 on day 5.
    await expect(createReservation(A.ownerCtx, A.branchId, booking({ time: "20:00" }))).rejects.toThrow(/already booked/);
    await expect(createReservation(A.ownerCtx, A.branchId, booking({ time: "18:00" }))).rejects.toThrow(/already booked/);
    await createReservation(A.ownerCtx, A.branchId, booking({ time: "20:30", guestName: "Right After" }));
    await createReservation(A.ownerCtx, A.branchId, booking({ tableId: small, guestName: "Other Table" }));
  });

  it("refuses a party bigger than the table, a past time and a table of another restaurant", async () => {
    await expect(createReservation(A.ownerCtx, A.branchId, booking({ tableId: small, partySize: 3, date: day(7) }))).rejects.toThrow(/seats 2/);
    await expect(createReservation(A.ownerCtx, A.branchId, booking({ date: day(-2) }))).rejects.toThrow();
    const bTable = (await createTable(B.ownerCtx, B.branchId, { label: "B-01", seats: 4 })).id;
    await expect(createReservation(A.ownerCtx, A.branchId, booking({ tableId: bTable, date: day(8) }))).rejects.toThrow();
  });

  it("lets only one of many simultaneous bookings for the same table and time win", async () => {
    const attempts = await Promise.allSettled(
      Array.from({ length: 6 }, (_, i) =>
        createReservation(A.ownerCtx, A.branchId, booking({ date: day(9), time: "21:00", guestName: `Racer ${i}` })),
      ),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const rows = await listReservations(A.ownerCtx, A.branchId, day(9));
    expect(rows.filter((r) => r.tableId === big && r.status === "booked")).toHaveLength(1);
  });

  it("changes a booking without re-entering the phone, and refuses a change that would clash", async () => {
    const made = await createReservation(A.ownerCtx, A.branchId, booking({ date: day(10), guestName: "Change Me" }));
    const moved = await updateReservation(
      A.ownerCtx,
      made.id,
      booking({ date: day(10), time: "13:00", phone: "", guestName: "Changed", partySize: 3 }),
    );
    expect(moved).toMatchObject({ guestName: "Changed", partySize: 3 });
    expect(moved.phone).toBe(made.phone);
    await createReservation(A.ownerCtx, A.branchId, booking({ date: day(10), time: "19:00", guestName: "Evening" }));
    await expect(
      updateReservation(A.ownerCtx, made.id, booking({ date: day(10), time: "19:30", phone: "" })),
    ).rejects.toThrow(/already booked/);
  });

  it("frees the table when a booking is cancelled, and never moves a closed booking again", async () => {
    const made = await createReservation(A.ownerCtx, A.branchId, booking({ date: day(11) }));
    await setReservationStatus(A.ownerCtx, made.id, "arrived");
    const cancelled = await setReservationStatus(A.ownerCtx, made.id, "cancelled");
    expect(cancelled.status).toBe("cancelled");
    await createReservation(A.ownerCtx, A.branchId, booking({ date: day(11), guestName: "Takes The Slot" }));
    await expect(setReservationStatus(A.ownerCtx, made.id, "arrived")).rejects.toThrow();
    await expect(setReservationStatus(A.ownerCtx, made.id, "no_show")).rejects.toThrow();
  });

  it("seats a booking by opening a normal table session, once, and refuses a table in use", async () => {
    const first = await createReservation(A.ownerCtx, A.branchId, booking({ date: day(12), guestName: "Seat Me" }));
    expect((await board(big)).status).toBe("free");
    const seated = await seatReservation(A.ownerCtx, first.id);
    expect(seated.status).toBe("seated");
    expect(seated.seatedSessionId).toBeTruthy();
    const onBoard = await board(big);
    expect(onBoard.status).toBe("ordering");
    expect(onBoard.sessionId).toBe(seated.seatedSessionId);

    await expect(seatReservation(A.ownerCtx, first.id)).rejects.toThrow();
    const second = await createReservation(A.ownerCtx, A.branchId, booking({ date: day(13), guestName: "Too Soon" }));
    await expect(seatReservation(A.ownerCtx, second.id)).rejects.toThrow(/in use/);
  });

  it("marks a table reserved from thirty minutes before the booking", async () => {
    const soon = new Date(Date.now() + 10 * 60_000);
    const p = zonedParts(soon, ZONE);
    const made = await createReservation(
      A.ownerCtx,
      A.branchId,
      booking({
        tableId: small,
        date: localDate(soon, ZONE),
        time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
        guestName: "Arriving Soon",
      }),
    );
    const marks = await listReservedTables(A.ownerCtx, A.branchId);
    expect(marks.map((m) => m.reservationId)).toContain(made.id);
    // A booking days away is not marked.
    expect(marks.some((m) => m.guestName === "Right After")).toBe(false);
  });

  it("runs the waitlist: add, list, seat at a table, and mark as left", async () => {
    const one = await addWaitlistEntry(A.ownerCtx, A.branchId, {
      guestName: "Walk In",
      phone: "9123456780",
      partySize: 2,
      quotedWaitMinutes: 20,
    });
    const two = await addWaitlistEntry(A.ownerCtx, A.branchId, { guestName: "Walk Out", phone: "9123456781", partySize: 5 });
    expect((await listWaitlist(A.ownerCtx, A.branchId)).map((w) => w.id)).toEqual(expect.arrayContaining([one.id, two.id]));

    const free = (await createTable(A.ownerCtx, A.branchId, { label: "R-03", seats: 6 })).id;
    await seatWaitlistEntry(A.ownerCtx, one.id, free);
    expect((await board(free)).status).toBe("ordering");
    await markWaitlistLeft(A.ownerCtx, two.id);
    const waiting = (await listWaitlist(A.ownerCtx, A.branchId)).map((w) => w.id);
    expect(waiting).not.toContain(one.id);
    expect(waiting).not.toContain(two.id);
    await expect(seatWaitlistEntry(A.ownerCtx, one.id, free)).rejects.toThrow();
  });

  it("refuses another restaurant and a person without the permission, and leaves the booking alone", async () => {
    const made = await createReservation(A.ownerCtx, A.branchId, booking({ date: day(14), guestName: "Private" }));
    await expect(listReservations(B.ownerCtx, A.branchId, day(14))).rejects.toThrow();
    await expect(setReservationStatus(B.ownerCtx, made.id, "cancelled")).rejects.toThrow();
    await expect(seatReservation(B.ownerCtx, made.id, big)).rejects.toThrow();
    const cashier = await A.cashierCtx();
    await expect(listReservations(cashier, A.branchId, day(14))).rejects.toThrow();
    await expect(createReservation(cashier, A.branchId, booking({ date: day(15) }))).rejects.toThrow();
    const again = await listReservations(A.ownerCtx, A.branchId, day(14));
    expect(again.find((r) => r.id === made.id)?.status).toBe("booked");
  });
});
