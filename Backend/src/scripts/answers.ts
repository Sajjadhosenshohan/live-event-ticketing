// Prints the answers for ANSWERS.md by running the real code: npm run answers
// It uses its own database (ANSWERS_DATABASE_URL) and wipes its bookings first.
import { clock } from "../lib/clock";
import { prisma } from "../lib/db";
import { jobs, redis } from "../lib/redis";
import { cancelSeats } from "../modules/bookings/bookings.service";
import { createHold } from "../modules/holds/holds.service";
import { receiveWebhook, sign } from "../modules/payments/payments.service";
import { daily, sections } from "../modules/reports/reports.service";
import { loadVenue } from "./seed";

const bdt = (p: number) => (p / 100).toFixed(2);
const B: [string, string, string[], string | null][] = [
  ["B1", "2026-12-30T17:45:00Z", ["A-1", "A-2"], null],
  ["B2", "2026-12-30T18:15:00Z", ["C-1", "C-2", "C-3", "C-4"], "STAGE15"],
  ["B3", "2026-12-31T17:59:59Z", ["G-1", "G-2", "G-3"], "STAGE15"],
  ["B4", "2026-12-31T18:00:00Z", ["G-4", "G-5", "G-6"], "STAGE15"],
  ["B5", "2027-01-09T18:00:00Z", ["D-5", "D-6", "D-7", "H-8"], "STAGE15"],
  ["B6", "2027-01-10T06:30:00Z", ["A-3", "A-4", "A-5", "A-6", "A-7", "A-8"], null],
];

async function main() {
  await prisma.$executeRawUnsafe(`TRUNCATE "Ticket", "BookingSeat", "Booking", "WebhookEvent" RESTART IDENTITY`);
  const event = await loadVenue();
  const customer = await prisma.user.findUniqueOrThrow({ where: { email: "customer@test.com" } });
  const ids: Record<string, number> = {};

  console.log("Q1. Payable per booking");
  let total = 0;
  for (const [name, at, seats, coupon] of B) {
    clock.set(at);
    const b = await createHold(customer.id, event.id, seats, coupon, name);
    const raw = JSON.stringify({ event_id: `evt_${name}`, type: "payment.succeeded", payment_ref: b.paymentRef, amount: b.payable / 100 });
    const ts = Math.floor(clock.now().getTime() / 1000);
    await receiveWebhook(raw, String(ts), sign(ts, raw));
    ids[name] = b.id;
    total += b.payable;
    console.log(`  ${name}: gross ${bdt(b.gross)}, early bird ${bdt(b.earlyBird)}, subtotal ${bdt(b.subtotal)}, ` +
      `discount ${bdt(b.discount)} (${b.discountCode ?? "none"}), fee ${bdt(b.serviceFee)}, VAT ${bdt(b.vat)}, payable ${bdt(b.payable)}`);
  }
  console.log(`  Total: ${bdt(total)}`);

  console.log("\nQ2. Revenue per business day (Asia/Dhaka)");
  for (const d of await daily(event.id, "2026-12-30", "2027-01-10"))
    if (d.bookings) console.log(`  ${d.day}: ${bdt(d.revenue)} BDT, ${d.bookings} bookings`);
  for (const [name, at] of B) {
    const utc = at.slice(0, 10);
    const dhaka = new Date(Date.parse(at) + 6 * 3_600_000).toISOString().slice(0, 10);
    if (utc !== dhaka) console.log(`  ${name} would land on ${utc} by UTC date instead of ${dhaka}`);
  }

  console.log("\nQ3. B5 working: see the line above; at", new Date(B[4][1]).toISOString(), "= 2027-01-10 00:00 Dhaka, the coupon ends at that instant");

  console.log("\nQ4. B2 cancels C-3, C-4 at 2027-01-12T13:00:01Z");
  clock.set("2027-01-12T13:00:01Z");
  const after = await cancelSeats(ids.B2, customer.id, ["C-3", "C-4"]);
  const hours = (Date.parse("2027-01-15T13:00:00Z") - clock.now().getTime()) / 3_600_000;
  const refunded = after.seats.filter((s) => s.cancelledAt);
  refunded.forEach((s) => console.log(`  ${s.label}: net ${bdt(s.net)}, refund ${bdt(s.refund)}`));
  console.log(`  Total refund ${bdt(refunded.reduce((a, s) => a + s.refund, 0))}; ${hours.toFixed(4)} hours before the event`);

  console.log("\nQ5. Occupancy after Q4");
  for (const s of await sections(event.id, "2026-12-01", "2027-01-31")) console.log(`  ${s.section}: ${s.sold}/${s.seats} = ${s.occupancy.toFixed(2)}%`);

  console.log("\nQ6. Row of 12, single-seat customers only, plain rule (no D2 exception)");
  console.log("  " + q6(12));

  console.log("\nQ7. Signature of the second Appendix C example");
  console.log("  " + sign(1798700300, '{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}', "whsec_fullstack_test"));
}

// Walks every arrangement reachable by legal single-seat bookings and keeps the smallest dead end.
// Plain rule: a booking is illegal if it creates a new lonely seat (no D2 exception).
function q6(n: number) {
  const lone = (t: boolean[], k: number) => !t[k] && (k === 0 || t[k - 1]) && (k === n - 1 || t[k + 1]);
  const legal = (t: boolean[], i: number) => {
    const after = t.map((x, k) => x || k === i);
    return !t[i] && !after.some((_, k) => lone(after, k) && !lone(t, k));
  };
  const seen = new Set<string>();
  let best: boolean[] = Array(n).fill(true);
  const walk = (t: boolean[]) => {
    const key = t.map(Number).join("");
    if (seen.has(key)) return;
    seen.add(key);
    const moves = t.map((_, i) => i).filter((i) => legal(t, i));
    if (!moves.length && t.filter(Boolean).length < best.filter(Boolean).length) best = t;
    moves.forEach((i) => walk(t.map((x, k) => x || k === i)));
  };
  walk(Array(n).fill(false));
  return `${best.filter(Boolean).length} seats: ${best.map((x) => (x ? "X" : ".")).join(" ")} (X sold, . free)`;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await jobs.close();
    redis.disconnect();
  });
