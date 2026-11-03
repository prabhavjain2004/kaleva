"use server";

import { revalidatePath } from "next/cache";
import { formText } from "@/lib/http/form";
import { staffFormAction } from "@/modules/access";
import {
  addWaitlistEntry,
  createReservation,
  markWaitlistLeft,
  seatReservation,
  seatWaitlistEntry,
  setReservationStatus,
  updateReservation,
  type ReservationStatus,
} from "@/modules/reservations";

/** Server Actions for bookings and the waitlist (issue #81). Each one only passes what the form sent; the service checks everything. */

function bookingFields(fd: FormData) {
  return {
    guestName: formText(fd, "guestName"),
    phone: formText(fd, "phone"),
    partySize: formText(fd, "partySize"),
    date: formText(fd, "date"),
    time: formText(fd, "time"),
    durationMinutes: formText(fd, "durationMinutes") || undefined,
    tableId: formText(fd, "tableId") || null,
    notes: formText(fd, "notes") || null,
  };
}

function refresh(): void {
  revalidatePath("/app/tables");
  revalidatePath("/app/pos");
  revalidatePath("/app/dashboard");
}

export const createReservationAction = staffFormAction("reservations.createReservationAction", async (ctx, fd) => {
  await createReservation(ctx, formText(fd, "branchId"), bookingFields(fd));
  refresh();
  return { status: "ok", message: "Booking added." };
});

export const updateReservationAction = staffFormAction("reservations.updateReservationAction", async (ctx, fd) => {
  await updateReservation(ctx, formText(fd, "reservationId"), bookingFields(fd));
  refresh();
  return { status: "ok", message: "Booking saved." };
});

export const setReservationStatusAction = staffFormAction("reservations.setReservationStatusAction", async (ctx, fd) => {
  await setReservationStatus(ctx, formText(fd, "reservationId"), formText(fd, "status") as ReservationStatus);
  refresh();
  return { status: "ok", message: "Booking updated." };
});

export const seatReservationAction = staffFormAction("reservations.seatReservationAction", async (ctx, fd) => {
  await seatReservation(ctx, formText(fd, "reservationId"), formText(fd, "tableId") || null);
  refresh();
  return { status: "ok", message: "Seated. The table is open for orders." };
});

export const addWaitlistEntryAction = staffFormAction("reservations.addWaitlistEntryAction", async (ctx, fd) => {
  await addWaitlistEntry(ctx, formText(fd, "branchId"), {
    guestName: formText(fd, "guestName"),
    phone: formText(fd, "phone"),
    partySize: formText(fd, "partySize"),
    quotedWaitMinutes: formText(fd, "quotedWaitMinutes") || null,
  });
  refresh();
  return { status: "ok", message: "Added to the waitlist." };
});

export const seatWaitlistEntryAction = staffFormAction("reservations.seatWaitlistEntryAction", async (ctx, fd) => {
  await seatWaitlistEntry(ctx, formText(fd, "entryId"), formText(fd, "tableId"));
  refresh();
  return { status: "ok", message: "Seated. The table is open for orders." };
});

export const markWaitlistLeftAction = staffFormAction("reservations.markWaitlistLeftAction", async (ctx, fd) => {
  await markWaitlistLeft(ctx, formText(fd, "entryId"));
  refresh();
  return { status: "ok", message: "Removed from the waitlist." };
});
