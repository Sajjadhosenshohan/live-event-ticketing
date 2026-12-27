import { prisma } from "../../lib/db";
import { clock } from "../../lib/clock";
import { ApiError } from "../../lib/http";
import { Promo } from "../pricing/pricing";

export const listEvents = (organizerId?: number) =>
  prisma.event.findMany({
    where: organizerId ? { organizerId } : {},
    select: { id: true, name: true, startsAt: true },
    orderBy: { startsAt: "asc" },
  });

// Event with its layout and rules. Everything the UI and the engine need comes from here.
export async function getEvent(id: number) {
  const event = await prisma.event.findUnique({
    where: { id },
    include: {
      sections: { orderBy: { sort: "asc" } },
      rows: { orderBy: { sort: "asc" }, include: { seats: { orderBy: { number: "asc" } } } },
      promotions: true,
      refundTiers: true,
    },
  });
  if (!event) throw new ApiError(404, "Event not found");
  return { ...event, promotions: event.promotions as Promo[] };
}

// Current state of every seat plus the sequence number it matches. One query = one snapshot.
export async function seatMap(eventId: number, userId?: number) {
  const now = clock.now();
  const [[event], seats] = await prisma.$transaction(
    [
      prisma.$queryRaw<{ seq: number }[]>`SELECT seq FROM "Event" WHERE id = ${eventId}`,
      prisma.$queryRaw<{ id: number; state: string; holdExpiresAt: Date | null; mine: boolean }[]>`
        SELECT s.id,
          CASE WHEN b.status = 'PAID' THEN 'SOLD' WHEN b."expiresAt" > ${now} THEN 'HELD' ELSE 'FREE' END AS state,
          CASE WHEN b.status <> 'PAID' AND b."expiresAt" > ${now} THEN b."expiresAt" END AS "holdExpiresAt",
          COALESCE(b."userId" = ${userId ?? 0}, false) AS mine
        FROM "Seat" s JOIN "SeatRow" r ON r.id = s."rowId"
        LEFT JOIN "BookingSeat" bs ON bs."seatId" = s.id AND bs.active
        LEFT JOIN "Booking" b ON b.id = bs."bookingId"
        WHERE r."eventId" = ${eventId}`,
    ],
    { isolationLevel: "RepeatableRead" }
  );
  if (!event) throw new ApiError(404, "Event not found");
  return { seq: event.seq, serverNow: now, seats };
}
