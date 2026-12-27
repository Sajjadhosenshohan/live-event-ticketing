import { describe, expect, it } from "vitest";
import { queries } from "../src/lib/db";
import { bookingList, daily, sections } from "../src/modules/reports/reports.service";
import { customers, reset, sold } from "./helpers";

const counted = async (fn: () => Promise<unknown>) => {
  const before = queries.count;
  await fn();
  return queries.count - before;
};

describe("reports (Part F)", () => {
  it("TC-22 the same number of SQL queries for 10 rows and 100 rows", async () => {
    const event = await reset();
    const [u] = await customers(1);
    const rows = ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "L", "M"];
    for (const r of rows) for (let n = 1; n <= 10; n++) await sold(event, u, [`${r}-${n}`]);
    const ten = await counted(() => bookingList(event, { limit: 10 }));
    const hundred = await counted(() => bookingList(event, { limit: 100 }));
    expect(ten).toBe(1);
    expect(hundred).toBe(ten);
    expect(await counted(() => daily(event, "2026-12-01", "2026-12-31"))).toBe(1);
    expect(await counted(() => sections(event, "2026-12-01", "2026-12-31"))).toBe(1);
  });

  it("daily revenue includes days with no sales", async () => {
    const event = await reset();
    const days = await daily(event, "2026-12-01", "2026-12-31");
    expect(days).toHaveLength(31);
    expect(days.every((d) => d.bookings === 0)).toBe(true);
  });
});
