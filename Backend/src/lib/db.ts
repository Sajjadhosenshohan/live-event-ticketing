import { Prisma, PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
// Counts SQL statements, so tests can check that a report's query count does not grow with rows (TC-22)
export const queries = { count: 0 };
prisma.$on("query", () => queries.count++);
export type Tx = Prisma.TransactionClient;

// Every write path runs in one of these. Waits are long because holds queue on row locks.
export const transaction = <T>(fn: (tx: Tx) => Promise<T>) =>
  prisma.$transaction(fn, { maxWait: 20_000, timeout: 20_000 });

// Bumps the event's sequence number inside the caller's transaction (see D6)
export const bumpSeq = async (tx: Tx, eventId: number) => {
  const [row] = await tx.$queryRaw<{ seq: number }[]>`
    UPDATE "Event" SET seq = seq + 1 WHERE id = ${eventId} RETURNING seq`;
  return row.seq;
};

// Locks venue rows in id order so two requests can never deadlock (TC-07)
export const lockRows = (tx: Tx, rowIds: number[]) =>
  tx.$queryRaw`SELECT id FROM "SeatRow" WHERE id = ANY(${rowIds}) ORDER BY id FOR UPDATE`;

// Frees holds that have expired in the locked rows, so they are free without the worker (TC-14)
export const releaseExpired = (tx: Tx, rowIds: number[], now: Date) =>
  tx.$queryRaw<{ seatId: number }[]>`
    UPDATE "BookingSeat" bs SET active = false
    FROM "Booking" b, "Seat" s
    WHERE bs."bookingId" = b.id AND bs."seatId" = s.id AND bs.active
      AND b.status IN ('HELD', 'AMOUNT_MISMATCH') AND b."expiresAt" <= ${now}
      AND s."rowId" = ANY(${rowIds})
    RETURNING bs."seatId"`;
