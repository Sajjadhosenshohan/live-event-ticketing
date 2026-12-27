import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/db";
import { jobs, redis } from "../src/lib/redis";
import { issueTickets, receiveWebhook, sign } from "../src/modules/payments/payments.service";
import { customers, minutes, reset, tryHold, webhook } from "./helpers";

let event: number;
let users: number[];
beforeEach(async () => {
  event = await reset();
  users = await customers(2);
});
afterAll(async () => {
  await jobs.close();
  redis.disconnect();
});

const status = async (id: number) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;

describe("payments (Part C)", () => {
  it("signature matches the Appendix C example", () => {
    const body = '{"event_id":"evt_1001","type":"payment.succeeded","payment_ref":"PAY-1001","amount":7220}';
    expect(sign(1798700000, body, "whsec_fullstack_test")).toBe("80b3d49b457bfe360e0575fcdb493bc3e406db312494266eddb9018c71d6d7d4");
  });

  it("TC-16 the same success delivered 3 times in parallel: paid once, one ticket per seat", async () => {
    const { booking } = await tryHold(users[0], event, ["A-1", "A-2"]);
    const outcomes = await Promise.all([1, 2, 3].map(() => webhook(booking!.paymentRef, booking!.payable / 100, "payment.succeeded", "evt_same")));
    expect(outcomes.map((o) => o.outcome).sort()).toEqual(["already paid", "already paid", "paid"]);
    await Promise.all([1, 2, 3].map(() => issueTickets(booking!.id)));
    expect(await prisma.ticket.count()).toBe(2);
    expect(await prisma.webhookEvent.count()).toBe(3);
  });

  it("TC-17 a failure after a success leaves the booking paid", async () => {
    const { booking } = await tryHold(users[0], event, ["A-1", "A-2"]);
    await webhook(booking!.paymentRef, booking!.payable / 100);
    await webhook(booking!.paymentRef, booking!.payable / 100, "payment.failed");
    expect(await status(booking!.id)).toBe("PAID");
  });

  it("TC-18 a late payment for seats already sold is marked for refund", async () => {
    const late = (await tryHold(users[0], event, ["A-1", "A-2"])).booking!;
    minutes(9);
    const other = (await tryHold(users[1], event, ["A-1", "A-2"])).booking!;
    await webhook(other.paymentRef, other.payable / 100);
    await webhook(late.paymentRef, late.payable / 100);
    expect(await status(late.id)).toBe("REFUND_DUE");
    expect(await status(other.id)).toBe("PAID");
    expect(await prisma.bookingSeat.count({ where: { active: true, bookingId: other.id } })).toBe(2);
  });

  it("a late payment keeps the seats when they are still free (D3)", async () => {
    const late = (await tryHold(users[0], event, ["A-1", "A-2"])).booking!;
    minutes(9);
    await webhook(late.paymentRef, late.payable / 100);
    expect(await status(late.id)).toBe("PAID");
  });

  it("a wrong amount is not confirmed and says why", async () => {
    const { booking } = await tryHold(users[0], event, ["A-1"]);
    await webhook(booking!.paymentRef, 1);
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: booking!.id } });
    expect(b.status).toBe("AMOUNT_MISMATCH");
    expect(b.problem).toMatch(/payable/);
  });

  it("TC-19 a changed body or a 6-minute-old timestamp is rejected with no change", async () => {
    const { booking } = await tryHold(users[0], event, ["A-1"]);
    const raw = JSON.stringify({ event_id: "e1", type: "payment.succeeded", payment_ref: booking!.paymentRef, amount: booking!.payable / 100 });
    const ts = Math.floor(Date.parse("2026-12-28T12:00:00+06:00") / 1000);
    await expect(receiveWebhook(raw.replace("e1", "e2"), String(ts), sign(ts, raw))).rejects.toMatchObject({ status: 401 });
    await expect(receiveWebhook(raw, String(ts - 360), sign(ts - 360, raw))).rejects.toMatchObject({ status: 401 });
    expect(await status(booking!.id)).toBe("HELD");
    expect(await prisma.webhookEvent.count()).toBe(0);
  });
});
