import { BookingStatus } from "@prisma/client";
import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import config from "../../config";
import { clock } from "../../lib/clock";
import { bumpSeq, lockRows, prisma, releaseExpired, transaction, Tx } from "../../lib/db";
import { ApiError } from "../../lib/http";
import { jobs, publishSeats, queueTickets } from "../../lib/redis";

export const sign = (timestamp: number | string, rawBody: string, secret = config.webhookSecret) =>
  createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

// D4: the only allowed moves. The UPDATE's WHERE makes an illegal or repeated move a no-op.
const allowedFrom: Record<BookingStatus, BookingStatus[]> = {
  HELD: [],
  PAID: ["HELD", "EXPIRED"],
  EXPIRED: ["HELD"],
  REFUND_DUE: ["HELD", "EXPIRED"],
  AMOUNT_MISMATCH: ["HELD", "EXPIRED"],
  CANCELLED: ["PAID"],
};
export const move = async (tx: Tx, id: number, to: BookingStatus, data: object = {}) =>
  (await tx.booking.updateMany({ where: { id, status: { in: allowedFrom[to] } }, data: { status: to, ...data } })).count === 1;

type WebhookBody = { event_id: string; type: string; payment_ref: string; amount: number };

export async function receiveWebhook(rawBody: string, timestamp?: string, signature?: string) {
  // Reject before touching anything: bad signature, or a timestamp more than 5 minutes off
  const now = clock.now();
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now.getTime() / 1000 - ts) > 300) throw new ApiError(401, "Stale or missing timestamp");
  const expected = Buffer.from(sign(ts, rawBody));
  const given = Buffer.from(signature || "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new ApiError(401, "Bad signature");

  const body = JSON.parse(rawBody) as WebhookBody;
  const stored = await prisma.webhookEvent.create({
    data: { eventId: body.event_id, type: body.type, paymentRef: body.payment_ref, amount: body.amount, rawBody, receivedAt: now },
  });
  const { outcome, bookingId, eventId, seq, seatIds } = await transaction((tx) => applyPayment(tx, body, now));
  await prisma.webhookEvent.update({ where: { id: stored.id }, data: { outcome } });
  if (seq) publishSeats(eventId!, seq, seatIds!.map((id: number) => ({ id, state: "SOLD" })));
  // Queued on every delivery of a paid booking, so a crash before this line heals on the retry (C3)
  if (bookingId) await queueTickets(bookingId);
  return { outcome };
}

type Applied = { outcome: string; bookingId?: number; eventId?: number; seq?: number; seatIds?: number[] };

async function applyPayment(tx: Tx, body: WebhookBody, now: Date): Promise<Applied> {
  const [booking] = await tx.$queryRaw<{ id: number; status: BookingStatus; payable: number; expiresAt: Date; eventId: number }[]>`
    SELECT id, status, payable, "expiresAt", "eventId" FROM "Booking" WHERE "paymentRef" = ${body.payment_ref} FOR UPDATE`;
  if (!booking) return { outcome: "unknown payment" };
  const paid = { outcome: "already paid", bookingId: booking.id };

  if (body.type === "payment.failed") {
    // A failure never undoes a success (TC-17). A held booking can still be paid again before expiry.
    if (booking.status !== "HELD") return { outcome: `ignored, booking is ${booking.status}` };
    await tx.booking.update({ where: { id: booking.id }, data: { problem: "Last payment attempt failed" } });
    return { outcome: "failed" };
  }
  if (body.type !== "payment.succeeded") return { outcome: "ignored type" };
  if (booking.status === "PAID") return paid;
  if (body.amount * 100 !== booking.payable) {
    await move(tx, booking.id, "AMOUNT_MISMATCH", { problem: `Paid ${body.amount} BDT, payable is ${booking.payable / 100} BDT` });
    return { outcome: "amount mismatch" };
  }
  if (!allowedFrom.PAID.includes(booking.status)) return { outcome: `ignored, booking is ${booking.status}` };

  // D3: a late payment keeps its seats only if nobody else holds or bought them meanwhile
  const seats = await tx.bookingSeat.findMany({ where: { bookingId: booking.id, cancelledAt: null }, include: { seat: true } });
  const rowIds = [...new Set(seats.map((s) => s.seat.rowId))];
  await lockRows(tx, rowIds);
  await releaseExpired(tx, rowIds, now);
  const others = await tx.bookingSeat.count({
    where: { active: true, bookingId: { not: booking.id }, seatId: { in: seats.map((s) => s.seatId) } },
  });
  if (others > 0) {
    await tx.bookingSeat.updateMany({ where: { bookingId: booking.id }, data: { active: false } });
    await move(tx, booking.id, "REFUND_DUE", { problem: "Paid after the hold expired and the seats were sold; refund the full amount" });
    return { outcome: "refund due" };
  }
  await tx.bookingSeat.updateMany({ where: { bookingId: booking.id, cancelledAt: null }, data: { active: true } });
  await move(tx, booking.id, "PAID", { paidAt: now, problem: null });
  return { ...paid, outcome: "paid", eventId: booking.eventId, seatIds: seats.map((s) => s.seatId), seq: await bumpSeq(tx, booking.eventId) };
}

// Background job, safe to run any number of times: one ticket per seat, enforced by a unique index
export async function issueTickets(bookingId: number) {
  const seats = await prisma.bookingSeat.findMany({ where: { bookingId, active: true, booking: { status: "PAID" } } });
  const { count } = await prisma.ticket.createMany({
    data: seats.map((s) => ({ bookingSeatId: s.id, code: `TKT-${randomUUID().slice(0, 12).toUpperCase()}` })),
    skipDuplicates: true,
  });
  return count;
}

// Worker sweep: marks expired holds, frees their seats, and re-queues tickets that never got made
export async function sweep() {
  const now = clock.now();
  const expired = await prisma.booking.findMany({ where: { status: "HELD", expiresAt: { lte: now } }, select: { id: true }, take: 200 });
  for (const { id } of expired) {
    const done = await transaction(async (tx) => {
      // Same lock order as the webhook: booking first, then rows
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${id} FOR UPDATE`;
      const seats = await tx.bookingSeat.findMany({ where: { bookingId: id, active: true }, include: { seat: true } });
      await lockRows(tx, [...new Set(seats.map((s) => s.seat.rowId))]);
      if (!(await move(tx, id, "EXPIRED"))) return null;
      await tx.bookingSeat.updateMany({ where: { bookingId: id }, data: { active: false } });
      const event = await tx.booking.findUniqueOrThrow({ where: { id }, select: { eventId: true } });
      return { eventId: event.eventId, seatIds: seats.map((s) => s.seatId), seq: await bumpSeq(tx, event.eventId) };
    });
    if (done) publishSeats(done.eventId, done.seq, done.seatIds.map((sid) => ({ id: sid, state: "FREE" })));
  }
  const missing = await prisma.booking.findMany({ where: { status: "PAID", seats: { some: { active: true, ticket: null } } }, select: { id: true }, take: 200 });
  for (const b of missing) await queueTickets(b.id);
  return { expired: expired.length, ticketsQueued: missing.length };
}

// Fake gateway: the pay page's four buttons. The worker delivers the webhook, signing each attempt.
export type PayMode = "succeed" | "fail" | "twice" | "late";
export async function pay(bookingId: number, userId: number, mode: PayMode) {
  const booking = await prisma.booking.findFirst({ where: { id: bookingId, userId } });
  if (!booking) throw new ApiError(404, "Booking not found");
  const body = {
    event_id: `evt_${randomUUID().slice(0, 12)}`,
    type: mode === "fail" ? "payment.failed" : "payment.succeeded",
    payment_ref: booking.paymentRef,
    amount: booking.payable / 100,
  };
  const opts = { attempts: 6, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true };
  await jobs.add("webhook", body, { ...opts, delay: mode === "late" ? 9 * 60_000 : 0 });
  if (mode === "twice") await jobs.add("webhook", body, opts);
  return { paymentRef: booking.paymentRef, eventId: body.event_id, mode };
}

// Test hook for the "late" button: deliver delayed webhooks now instead of waiting 9 minutes
export async function deliverDelayedNow() {
  const delayed = await jobs.getDelayed();
  await Promise.all(delayed.map((j) => j.promote()));
  return { promoted: delayed.length };
}
