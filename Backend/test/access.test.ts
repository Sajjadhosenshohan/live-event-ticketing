import { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { signToken } from "../src/lib/auth";
import { prisma } from "../src/lib/db";
import { customers, reset, tryHold } from "./helpers";

let base: string;
const server = app.listen(0);
beforeAll(() => {
  base = `http://localhost:${(server.address() as AddressInfo).port}/api/v1`;
});
afterAll(() => server.close());

const get = (path: string, userId: number) =>
  fetch(base + path, { headers: { Authorization: `Bearer ${signToken(userId)}` } }).then((r) => r.status);

describe("access control (Part E)", () => {
  it("TC-20 another customer's booking is 404; a customer calling a report is 403", async () => {
    const event = await reset();
    const [a, b] = await customers(2);
    const { booking } = await tryHold(a, event, ["A-1"]);
    expect(await get(`/bookings/${booking!.id}`, a)).toBe(200);
    expect(await get(`/bookings/${booking!.id}`, b)).toBe(404);
    expect(await get(`/reports/events/${event}/daily?from=2026-12-01&to=2026-12-31`, b)).toBe(403);
  });

  it("an organizer cannot see another organizer's event", async () => {
    const event = await reset();
    const other = await prisma.user.upsert({ where: { email: "org2@test.local" }, update: {}, create: { email: "org2@test.local", name: "O2", passwordHash: "x", role: "ORGANIZER" } });
    expect(await get(`/reports/events/${event}/daily?from=2026-12-01&to=2026-12-31`, other.id)).toBe(404);
  });

  it("a hold needs an Idempotency-Key and a sign-in", async () => {
    const event = await reset();
    const [a] = await customers(1);
    const post = (headers: Record<string, string>) =>
      fetch(`${base}/events/${event}/holds`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ seats: ["A-1"] }) }).then((r) => r.status);
    expect(await post({})).toBe(401);
    expect(await post({ Authorization: `Bearer ${signToken(a)}` })).toBe(400);
  });
});
