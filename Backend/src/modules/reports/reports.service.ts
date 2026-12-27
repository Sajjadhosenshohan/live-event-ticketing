import { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/db";
import { ApiError } from "../../lib/http";

// Each report is one SQL statement, so the query count never grows with the data.
// Days are business days in Asia/Dhaka; `from` and `to` are inclusive dates (YYYY-MM-DD).
const TZ = "Asia/Dhaka";

export async function ownEvent(eventId: number, organizerId: number) {
  const event = await prisma.event.findFirst({ where: { id: eventId, organizerId }, select: { id: true } });
  if (!event) throw new ApiError(404, "Event not found");
}

export const daily = (eventId: number, from: string, to: string) =>
  prisma.$queryRaw<{ day: string; revenue: number; bookings: number }[]>`
    WITH agg AS (
      SELECT ("paidAt" AT TIME ZONE ${TZ})::date AS day, SUM(payable)::float8 AS revenue, COUNT(*)::int AS bookings
      FROM "Booking"
      WHERE "eventId" = ${eventId} AND "paidAt" IS NOT NULL
        AND "paidAt" >= (${from}::date::timestamp AT TIME ZONE ${TZ})
        AND "paidAt" < ((${to}::date + 1)::timestamp AT TIME ZONE ${TZ})
      GROUP BY 1)
    SELECT to_char(d, 'YYYY-MM-DD') AS day, COALESCE(revenue, 0) AS revenue, COALESCE(bookings, 0) AS bookings
    FROM generate_series(${from}::date, ${to}::date, interval '1 day') d
    LEFT JOIN agg ON agg.day = d::date
    ORDER BY d`;

// Seats sold now per section (occupancy), and refunds paid in the range.
// Sold = active seats minus the few active seats of bookings not yet paid; every part is an index scan.
export const sections = (eventId: number, from: string, to: string) =>
  prisma.$queryRaw<{ section: string; seats: number; sold: number; occupancy: number; refunds: number }[]>`
    WITH seats AS (
      SELECT r."sectionId", COUNT(*)::int AS n FROM "Seat" s JOIN "SeatRow" r ON r.id = s."rowId"
      WHERE r."eventId" = ${eventId} GROUP BY 1),
    active AS (
      SELECT "sectionId", COUNT(*)::int AS n FROM "BookingSeat" WHERE "eventId" = ${eventId} AND active GROUP BY 1),
    unpaid AS (
      SELECT bs."sectionId", COUNT(*)::int AS n FROM "Booking" b JOIN "BookingSeat" bs ON bs."bookingId" = b.id AND bs.active
      WHERE b."eventId" = ${eventId} AND b.status IN ('HELD', 'AMOUNT_MISMATCH') GROUP BY 1),
    refunds AS (
      SELECT "sectionId", SUM(refund)::float8 AS n FROM "BookingSeat"
      WHERE "eventId" = ${eventId} AND "cancelledAt" >= (${from}::date::timestamp AT TIME ZONE ${TZ})
        AND "cancelledAt" < ((${to}::date + 1)::timestamp AT TIME ZONE ${TZ}) GROUP BY 1)
    SELECT sec.name AS section, seats.n AS seats, COALESCE(active.n, 0) - COALESCE(unpaid.n, 0) AS sold,
      ROUND(100.0 * (COALESCE(active.n, 0) - COALESCE(unpaid.n, 0)) / seats.n, 2)::float AS occupancy,
      COALESCE(refunds.n, 0) AS refunds
    FROM "Section" sec JOIN seats ON seats."sectionId" = sec.id
    LEFT JOIN active ON active."sectionId" = sec.id
    LEFT JOIN unpaid ON unpaid."sectionId" = sec.id
    LEFT JOIN refunds ON refunds."sectionId" = sec.id
    WHERE sec."eventId" = ${eventId} ORDER BY sec.sort`;

// Keyset pagination (C4): `before` is the last id of the previous page, so no rows are skipped over
export async function bookingList(
  eventId: number,
  q: { email?: string; status?: BookingStatus; before?: number; limit: number }
) {
  const rows = await prisma.$queryRaw<{ id: number; email: string; status: string; payable: number; heldAt: Date; paidAt: Date | null; problem: string | null; seats: number }[]>`
    SELECT b.id, u.email, b.status::text, b.payable, b."heldAt", b."paidAt", b.problem,
      (SELECT COUNT(*)::int FROM "BookingSeat" x WHERE x."bookingId" = b.id) AS seats
    FROM "Booking" b JOIN "User" u ON u.id = b."userId"
    WHERE b."eventId" = ${eventId}
      ${q.status ? Prisma.sql`AND b.status = ${q.status}::"BookingStatus"` : Prisma.empty}
      ${q.email ? Prisma.sql`AND u.email ILIKE ${"%" + q.email.replace(/[%_\\]/g, "\\$&") + "%"}` : Prisma.empty}
      ${q.before ? Prisma.sql`AND b.id < ${q.before}` : Prisma.empty}
    ORDER BY b.id DESC LIMIT ${q.limit + 1}`;
  const page = rows.slice(0, q.limit);
  return { rows: page, next: rows.length > q.limit ? page[page.length - 1].id : null };
}
