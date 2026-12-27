import { clock } from "../../lib/clock";
import { bumpSeq, lockRows, prisma, transaction } from "../../lib/db";
import { ApiError } from "../../lib/http";
import { publishSeats } from "../../lib/redis";
import { refundFor } from "../pricing/pricing";

// Owner or the event's organizer may read a booking. Anyone else gets 404, as if it did not exist.
export async function bookingView(id: number, viewerId: number) {
  const booking = await prisma.booking.findFirst({
    where: { id, OR: [{ userId: viewerId }, { event: { organizerId: viewerId } }] },
    include: {
      event: { select: { id: true, name: true, startsAt: true } },
      seats: {
        orderBy: { id: "asc" },
        include: { ticket: { select: { code: true } }, seat: { select: { label: true, row: { select: { section: { select: { name: true } } } } } } },
      },
    },
  });
  if (!booking) throw new ApiError(404, "Booking not found");
  const { idempotencyKey, seats, ...rest } = booking;
  return {
    ...rest,
    serverNow: clock.now(),
    seats: seats.map(({ seat, ticket, ...s }) => ({ ...s, label: seat.label, section: seat.row.section.name, ticket: ticket?.code ?? null })),
  };
}

export const myBookings = (userId: number) =>
  prisma.booking.findMany({
    where: { userId },
    orderBy: { id: "desc" },
    select: { id: true, status: true, payable: true, heldAt: true, expiresAt: true, event: { select: { name: true } } },
  });

// Cancels some or all seats of a paid booking. Refund per seat comes from the event's refund tiers.
export async function cancelSeats(bookingId: number, userId: number, labels: string[]) {
  const wanted = new Set(labels.map((l) => l.trim().toUpperCase()));
  const result = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} AND "userId" = ${userId} FOR UPDATE`;
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, userId },
      include: { event: { include: { refundTiers: true } }, seats: { where: { active: true }, include: { seat: true } } },
    });
    if (!booking) throw new ApiError(404, "Booking not found");
    if (booking.status !== "PAID") throw new ApiError(409, "Only a paid booking can be cancelled");
    const targets = booking.seats.filter((s) => wanted.has(s.seat.label));
    if (!targets.length) throw new ApiError(422, "None of these seats are active in this booking");

    await lockRows(tx, [...new Set(targets.map((s) => s.seat.rowId))]);
    const now = clock.now();
    for (const s of targets)
      await tx.bookingSeat.update({
        where: { id: s.id },
        data: { active: false, cancelledAt: now, refund: refundFor(s.net, now, booking.event.startsAt, booking.event.refundTiers) },
      });
    if (targets.length === booking.seats.length)
      await tx.booking.updateMany({ where: { id: bookingId, status: "PAID" }, data: { status: "CANCELLED" } });
    return { eventId: booking.eventId, seatIds: targets.map((s) => s.seatId), seq: await bumpSeq(tx, booking.eventId) };
  });
  publishSeats(result.eventId, result.seq, result.seatIds.map((id) => ({ id, state: "FREE" })));
  return bookingView(bookingId, userId);
}
