import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { clock } from "../../lib/clock";
import { bumpSeq, lockRows, prisma, releaseExpired, transaction } from "../../lib/db";
import { ApiError } from "../../lib/http";
import { publishSeats } from "../../lib/redis";
import { bookingView } from "../bookings/bookings.service";
import { getEvent } from "../events/events.service";
import { priceBooking } from "../pricing/pricing";
import { lonelyViolations, Violation } from "./lonely";

const byKey = (userId: number, idempotencyKey: string) =>
  prisma.booking.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey } }, select: { id: true } });

export async function createHold(userId: number, eventId: number, seatLabels: string[], coupon: string | null, key: string) {
  const known = await byKey(userId, key);
  if (known) return bookingView(known.id, userId);

  const event = await getEvent(eventId);
  const labels = [...new Set(seatLabels.map((s) => s.trim().toUpperCase()))];
  const seats = new Map(event.rows.flatMap((row) => row.seats.map((s) => [s.label, { ...s, row }] as const)));
  const unknown = labels.filter((l) => !seats.has(l));
  if (unknown.length) throw new ApiError(422, `Unknown seats: ${unknown.join(", ")}`, { unknown });
  const chosen = labels.map((l) => seats.get(l)!);
  const rowIds = [...new Set(chosen.map((s) => s.rowId))];

  try {
    const booking = await transaction(async (tx) => {
      await lockRows(tx, rowIds);
      const again = await tx.booking.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: key } } });
      if (again) return again;

      const now = clock.now();
      await releaseExpired(tx, rowIds, now);
      const active = await tx.bookingSeat.findMany({
        where: { active: true, seat: { rowId: { in: rowIds } } },
        select: { seatId: true },
      });
      const takenIds = new Set(active.map((a) => a.seatId));
      const taken = chosen.filter((s) => takenIds.has(s.id)).map((s) => s.label);
      if (taken.length) throw new ApiError(409, `Already taken: ${taken.join(", ")}`, { taken });

      const violations: Violation[] = [];
      if (labels.length > event.maxSeats)
        violations.push({ rule: "MAX_SEATS", seats: labels, message: `A booking has at most ${event.maxSeats} seats` });
      const selected = new Set(labels);
      for (const row of event.rows.filter((r) => rowIds.includes(r.id)))
        violations.push(...lonelyViolations(row.seats.map((s) => ({ label: s.label, taken: takenIds.has(s.id) })), selected));
      if (violations.length) throw new ApiError(422, violations.map((v) => v.message).join("; "), { violations });

      const prices = new Map(event.sections.map((s) => [s.id, s.price]));
      const { lines, ...price } = priceBooking(
        chosen.map((s) => ({ seatId: s.id, label: s.label, sectionId: s.row.sectionId, price: prices.get(s.row.sectionId)!, rowSort: s.row.sort, number: s.number })),
        event.promotions,
        coupon,
        now,
        event
      );
      const created = await tx.booking.create({
        data: {
          eventId, userId, idempotencyKey: key, coupon, ...price,
          heldAt: now,
          expiresAt: new Date(now.getTime() + event.holdMinutes * 60_000),
          paymentRef: `PAY-${randomUUID().slice(0, 8).toUpperCase()}`,
          seats: { create: lines.map((l) => ({ eventId, sectionId: l.sectionId, seatId: l.seatId, price: l.price, earlyBird: l.earlyBird, net: l.net })) },
        },
      });
      return { ...created, seq: await bumpSeq(tx, eventId) };
    });
    // Published after commit, so a client never sees a change that rolled back
    if ("seq" in booking)
      publishSeats(eventId, booking.seq, chosen.map((s) => ({ id: s.id, state: "HELD", holdExpiresAt: booking.expiresAt })));
    return bookingView(booking.id, userId);
  } catch (err) {
    // The unique indexes are the last guard: same key raced on other rows, or a seat already active
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const raced = await byKey(userId, key);
      if (raced) return bookingView(raced.id, userId);
      throw new ApiError(409, "Some of these seats were just taken, please try again");
    }
    throw err;
  }
}
