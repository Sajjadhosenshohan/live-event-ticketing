import { beforeEach, describe, expect, it } from "vitest";
import { customers, minutes, reset, sold, tryHold } from "./helpers";

let event: number;
let users: number[];
beforeEach(async () => {
  event = await reset();
  users = await customers(50);
});

describe("seat holds (Part A)", () => {
  it("TC-01 seven seats are blocked", async () => {
    const r = await tryHold(users[0], event, ["A-1", "A-2", "A-3", "A-4", "A-5", "A-6", "A-7"]);
    expect(r.status).toBe(422);
    expect(r.details.violations.map((v: any) => v.rule)).toContain("MAX_SEATS");
  });

  it("TC-02 C-6,C-7 leaves C-5 alone; C-5,C-6 is fine", async () => {
    await sold(event, users[1], ["C-1", "C-2", "C-3", "C-4"]);
    const first = await tryHold(users[0], event, ["C-6", "C-7"]);
    expect(first.status).toBe(422);
    expect(first.details.violations.flatMap((v: any) => v.seats)).toEqual(["C-5"]);
    expect((await tryHold(users[0], event, ["C-5", "C-6"])).status).toBe(201);
  });

  it("TC-03 D-2,D-3,D-5 lists both D-1 and D-4", async () => {
    const r = await tryHold(users[0], event, ["D-2", "D-3", "D-5"]);
    expect(r.status).toBe(422);
    expect(r.details.violations.flatMap((v: any) => v.seats).sort()).toEqual(["D-1", "D-4"]);
  });

  it("TC-04 F-2 was already alone", async () => {
    await sold(event, users[1], ["F-1", "F-3"]);
    expect((await tryHold(users[0], event, ["F-2"])).status).toBe(201);
  });

  it("TC-05 50 customers race for C-1,C-2: one hold, 49 conflicts", async () => {
    const results = await Promise.all(users.map((u) => tryHold(u, event, ["C-1", "C-2"])));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const lost = results.filter((r) => r.status === 409);
    expect(lost).toHaveLength(49);
    lost.forEach((r) => expect(r.details.taken.sort()).toEqual(["C-1", "C-2"]));
  });

  it("TC-06 E-1,E-2 vs E-4,E-5 in parallel, 20 times: E-3 never alone", async () => {
    for (let i = 0; i < 20; i++) {
      event = await reset();
      const results = await Promise.all([tryHold(users[0], event, ["E-1", "E-2"]), tryHold(users[1], event, ["E-4", "E-5"])]);
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.find((r) => r.status !== 201)!.status).toBe(422);
    }
  });

  it("TC-07 same seats in opposite order, 20 times: one wins, no deadlock", async () => {
    for (let i = 0; i < 20; i++) {
      event = await reset();
      const results = await Promise.all([tryHold(users[0], event, ["C-1", "C-2", "C-3"]), tryHold(users[1], event, ["C-3", "C-2", "C-1"])]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    }
  });

  it("TC-14 an expired hold is free at once with no worker running", async () => {
    expect((await tryHold(users[0], event, ["B-1", "B-2"])).status).toBe(201);
    minutes(8);
    expect((await tryHold(users[1], event, ["B-1", "B-2"])).status).toBe(201);
  });

  it("TC-15 a double click with the same Idempotency-Key returns the same hold", async () => {
    const [a, b] = await Promise.all([tryHold(users[0], event, ["A-1", "A-2"], "click-1"), tryHold(users[0], event, ["A-1", "A-2"], "click-1")]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.booking!.id).toBe(a.booking!.id);
    expect(b.booking).toEqual(a.booking);
  });
});
