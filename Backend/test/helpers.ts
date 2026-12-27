import { clock } from "../src/lib/clock";
import { prisma } from "../src/lib/db";
import { createHold } from "../src/modules/holds/holds.service";
import { receiveWebhook, sign } from "../src/modules/payments/payments.service";
import { loadVenue } from "../src/scripts/seed";

// Empty venue: every booking, ticket and webhook removed; the seed venue and users kept
export async function reset() {
  clock.set("2026-12-28T12:00:00+06:00");
  await prisma.$executeRawUnsafe(`TRUNCATE "Ticket", "BookingSeat", "Booking", "WebhookEvent" RESTART IDENTITY`);
  const event = await loadVenue();
  return event.id;
}

export async function customers(n: number) {
  const users = [];
  for (let i = 0; i < n; i++)
    users.push(await prisma.user.upsert({
      where: { email: `c${i}@test.local` }, update: {},
      create: { email: `c${i}@test.local`, name: `C${i}`, passwordHash: "x" },
    }));
  return users.map((u) => u.id);
}

// HTTP-like status of a hold attempt: 201, or the ApiError status
export const tryHold = (userId: number, eventId: number, seats: string[], key = `${userId}-${seats}-${Math.random()}`, coupon: string | null = null) =>
  createHold(userId, eventId, seats, coupon, key).then(
    (b) => ({ status: 201, booking: b, details: undefined as any }),
    (e) => ({ status: e.status ?? 500, booking: null, details: e.details, error: e })
  );

// Marks seats sold without the lonely-seat rule (test setup only)
export async function sold(eventId: number, userId: number, labels: string[]) {
  const seats = await prisma.seat.findMany({ where: { label: { in: labels }, row: { eventId } }, include: { row: true } });
  const zero = { gross: 0, earlyBird: 0, subtotal: 0, discount: 0, serviceFee: 0, vat: 0, payable: 0 };
  await prisma.booking.create({
    data: {
      eventId, userId, ...zero, status: "PAID", idempotencyKey: `sold-${labels}`, paymentRef: `SOLD-${labels}`,
      heldAt: clock.now(), expiresAt: clock.now(), paidAt: clock.now(),
      seats: { create: seats.map((s) => ({ eventId, sectionId: s.row.sectionId, seatId: s.id, price: 0, earlyBird: 0, net: 0 })) },
    },
  });
}

// Signs and delivers a webhook the way the gateway does
export function webhook(paymentRef: string, amount: number, type = "payment.succeeded", eventId = `evt_${Math.random()}`) {
  const raw = JSON.stringify({ event_id: eventId, type, payment_ref: paymentRef, amount });
  const ts = Math.floor(clock.now().getTime() / 1000);
  return receiveWebhook(raw, String(ts), sign(ts, raw));
}

export const minutes = (n: number) => clock.set(new Date(clock.now().getTime() + n * 60_000));
