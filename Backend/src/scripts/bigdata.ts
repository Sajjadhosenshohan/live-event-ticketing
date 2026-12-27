// Creates "Large Test Event" with 220,000 seats and 200,000 paid one-seat bookings: npm run bigdata
// Everything is generated inside PostgreSQL, so it takes seconds, not hours.
import { prisma } from "../lib/db";

const NAME = "Large Test Event";
const BOOKINGS = Number(process.argv[2] || 200_000);

async function main() {
  if (await prisma.event.findUnique({ where: { name: NAME } })) return console.log(`${NAME} already exists`);
  const organizer = await prisma.user.findUniqueOrThrow({ where: { email: "organizer@test.com" } });
  const event = await prisma.event.create({
    data: {
      name: NAME, organizerId: organizer.id, startsAt: new Date("2027-03-01T13:00:00Z"),
      holdMinutes: 8, maxSeats: 6, feeBp: 250, feeMin: 4000, feeMax: 15000, vatBp: 500,
      refundTiers: { create: [{ minHours: 72, percentBp: 9000 }, { minHours: 24, percentBp: 5000 }, { minHours: 0, percentBp: 0 }] },
    },
  });
  const e = event.id;
  const run = (sql: string) => prisma.$executeRawUnsafe(sql.replaceAll(":e", String(e)));

  await run(`INSERT INTO "Section" ("eventId", name, price, sort)
    VALUES (:e, 'NORTH', 100000, 0), (:e, 'SOUTH', 150000, 1), (:e, 'EAST', 200000, 2), (:e, 'WEST', 250000, 3)`);
  await run(`INSERT INTO "SeatRow" ("eventId", "sectionId", label, sort)
    SELECT :e, s.id, s.name || '-' || g, s.sort * 1000 + g FROM "Section" s, generate_series(1, 550) g WHERE s."eventId" = :e`);
  await run(`INSERT INTO "Seat" ("rowId", number, label)
    SELECT r.id, n, r.label || '-' || n FROM "SeatRow" r, generate_series(1, 100) n WHERE r."eventId" = :e`);
  await run(`INSERT INTO "User" (email, name, "passwordHash")
    SELECT 'bulk' || g || '@example.com', 'Bulk ' || g, 'x' FROM generate_series(1, 20000) g ON CONFLICT DO NOTHING`);

  // One seat per booking, paid at a random moment over 60 days, priced with the same fee and VAT rules
  await run(`INSERT INTO "Booking" ("eventId", "userId", status, "idempotencyKey", "heldAt", "expiresAt", gross, "earlyBird",
      subtotal, discount, "serviceFee", vat, payable, "paymentRef", "paidAt")
    SELECT :e, u.first + (x.n % 20000), 'PAID', 'bulk-' || x.seat, x.at, x.at + interval '8 minutes', x.price, 0,
      x.price, 0, x.fee, x.vat, ((x.price + x.fee + x.vat + 50) / 100) * 100, 'BULK-' || x.seat, x.at
    FROM (SELECT MIN(id) AS first FROM "User" WHERE email LIKE 'bulk%@example.com') u,
    LATERAL (
      SELECT s.id AS seat, sec.price, row_number() OVER () AS n,
        timestamptz '2026-11-01 00:00+06' + random() * interval '60 days' AS at,
        LEAST(15000, GREATEST(4000, (sec.price * 250 + 5000) / 10000)) AS fee,
        ((sec.price + LEAST(15000, GREATEST(4000, (sec.price * 250 + 5000) / 10000))) * 500 + 5000) / 10000 AS vat
      FROM "Seat" s JOIN "SeatRow" r ON r.id = s."rowId" JOIN "Section" sec ON sec.id = r."sectionId"
      WHERE r."eventId" = :e ORDER BY random() LIMIT ${BOOKINGS}) x`);
  await run(`INSERT INTO "BookingSeat" ("bookingId", "eventId", "sectionId", "seatId", price, "earlyBird", net)
    SELECT b.id, :e, r."sectionId", s.id, b.gross, 0, b.gross FROM "Booking" b
    JOIN "Seat" s ON s.id = substring(b."idempotencyKey" from 6)::int JOIN "SeatRow" r ON r.id = s."rowId"
    WHERE b."eventId" = :e`);
  // About 2% of seats cancelled with a 90% refund, so the refunds report has data
  await run(`UPDATE "BookingSeat" SET active = false, "cancelledAt" = b."paidAt" + interval '1 day', refund = ((net::bigint * 9000 + 5000) / 10000)::int
    FROM "Booking" b WHERE b.id = "bookingId" AND "BookingSeat"."eventId" = :e AND "BookingSeat".id % 50 = 0`);
  // VACUUM sets the visibility map, so the report indexes can answer without reading the table
  await run(`VACUUM ANALYZE`);
  console.log(`created event ${e} with ${BOOKINGS} paid bookings`);
}

main().finally(() => prisma.$disconnect());
