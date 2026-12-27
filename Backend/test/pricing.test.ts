import { describe, expect, it } from "vitest";
import venue from "../seed/venue.json";
import { priceBooking, Promo, refundFor } from "../src/modules/pricing/pricing";

// Builds engine input straight from the seed file, the same data the database holds
const sections = venue.event.sections.map((s, i) => ({ ...s, id: i + 1 }));
const rows = sections.flatMap((s) => s.rows.map((r) => ({ label: r, section: s })));
const seat = (label: string) => {
  const [r, n] = label.split("-");
  const row = rows.findIndex((x) => x.label === r);
  return { seatId: row * 100 + +n, label, sectionId: rows[row].section.id, price: rows[row].section.price, rowSort: row, number: +n };
};
const promos: Promo[] = venue.event.promotions.map((p: any) => ({
  code: p.code, kind: p.kind, percentBp: p.percentBp, minSeats: p.minSeats ?? 0, minSubtotal: p.minSubtotal ?? 0,
  cap: p.cap ?? null, coupon: p.coupon ?? null, priority: p.priority ?? 0, endsAt: p.endsAt ? new Date(p.endsAt) : null,
  sectionIds: (p.sections ?? []).map((n: string) => sections.find((s) => s.name === n)!.id),
}));
const price = (labels: string[], at: string, coupon: string | null = "STAGE15") =>
  priceBooking(labels.map(seat), promos, coupon, new Date(at), venue.event);
const bdt = (poisha: number) => poisha / 100;

const X = ["C-1", "C-2", "G-1", "G-2", "G-3"];
const Y = ["A-1", "A-2", "A-3", "A-4", "A-5", "A-6"];
const Z = ["H-1", "H-2", "H-3", "H-4"];

describe("pricing (Section 9)", () => {
  it("TC-08 X before New Year with STAGE15", () => {
    const p = price(X, "2026-12-31T23:59:59+06:00");
    expect([p.earlyBird, p.subtotal, p.discount, p.discountCode, p.serviceFee, p.vat, p.payable].map((v) => (typeof v === "number" ? bdt(v) : v)))
      .toEqual([999, 7326, 600, "STAGE15", 150, 343.8, 7220]);
  });
  it("TC-09 X at New Year: group wins", () => {
    const p = price(X, "2027-01-01T00:00:00+06:00");
    expect([p.earlyBird, p.subtotal, p.discount, p.discountCode, p.serviceFee, p.vat, p.payable].map((v) => (typeof v === "number" ? bdt(v) : v)))
      .toEqual([0, 8325, 666, "GROUP", 150, 390.45, 8199]);
  });
  it("TC-10 Y at New Year", () => {
    const p = price(Y, "2027-01-01T00:00:00+06:00");
    expect([p.discount, p.vat, p.payable].map(bdt)).toEqual([1680, 973.5, 20444]);
  });
  it("TC-11 Z: subtotal too low for the coupon", () => {
    const p = price(Z, "2026-12-31T23:59:59+06:00");
    expect([p.subtotal, p.discount, p.serviceFee, p.vat, p.payable].map(bdt)).toEqual([4488, 359.04, 103.22, 211.61, 4444]);
    expect(p.discountCode).toBe("GROUP");
  });
  it("TC-12 net prices of the TC-08 booking", () => {
    const p = price(X, "2026-12-31T23:59:59+06:00");
    expect(p.lines.map((l) => bdt(l.net))).toEqual([1817.83, 1817.84, 1030.11, 1030.11, 1030.11]);
    expect(bdt(p.lines.reduce((a, l) => a + l.net, 0))).toBe(6726);
  });
  it("TC-13 refunds at exactly 72 hours, and one second later", () => {
    const p = price(X, "2026-12-31T23:59:59+06:00");
    const starts = new Date(venue.event.startsAt);
    const [c1, g3] = [p.lines[0].net, p.lines[4].net];
    const at = (t: string) => [c1, g3].map((n) => bdt(refundFor(n, new Date(t), starts, venue.event.refundTiers)));
    expect(at("2027-01-12T19:00:00+06:00")).toEqual([1636.05, 927.1]);
    expect(at("2027-01-12T19:00:01+06:00")).toEqual([908.92, 515.06]);
  });
});
