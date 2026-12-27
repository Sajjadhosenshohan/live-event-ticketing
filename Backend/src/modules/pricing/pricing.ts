// Pure pricing: no database, no clock. All money is integer poisha, rates are basis points.

export type PriceSeat = { seatId: number; label: string; sectionId: number; price: number; rowSort: number; number: number };
export type Promo = {
  code: string;
  kind: "SEAT" | "BOOKING";
  percentBp: number;
  sectionIds: number[];
  minSeats: number;
  minSubtotal: number;
  cap: number | null;
  endsAt: Date | null;
  coupon: string | null;
  priority: number;
};
export type Fees = { feeBp: number; feeMin: number; feeMax: number; vatBp: number };

// Percentage rounded half-up to the poisha
export const pct = (amount: number, bp: number) => Math.floor((amount * bp + 5000) / 10000);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function priceBooking(seats: PriceSeat[], promotions: Promo[], coupon: string | null, at: Date, fees: Fees) {
  const live = promotions.filter((p) => !p.endsAt || at < p.endsAt);
  const ordered = [...seats].sort((a, b) => a.rowSort - b.rowSort || a.number - b.number);

  // Steps 1-2: gross and per-seat early bird
  const lines = ordered.map((s) => {
    const earlyBird = sum(
      live.filter((p) => p.kind === "SEAT" && p.sectionIds.includes(s.sectionId)).map((p) => pct(s.price, p.percentBp))
    );
    return { ...s, earlyBird, afterEarlyBird: s.price - earlyBird, net: 0 };
  });
  const gross = sum(lines.map((l) => l.price));
  const earlyBird = sum(lines.map((l) => l.earlyBird));
  const subtotal = gross - earlyBird;

  // Step 3: one booking discount, the larger wins, a tie goes to the lower priority
  const entered = coupon?.trim().toUpperCase() || null;
  const best = live
    .filter((p) => p.kind === "BOOKING" && (!p.coupon || p.coupon === entered))
    .filter((p) => seats.length >= p.minSeats && subtotal >= p.minSubtotal)
    .map((p) => ({ code: p.code, priority: p.priority, amount: Math.min(pct(subtotal, p.percentBp), p.cap ?? Infinity) }))
    .sort((a, b) => b.amount - a.amount || a.priority - b.priority)[0];
  const discount = best?.amount ?? 0;

  // Steps 4-6
  const afterDiscount = subtotal - discount;
  const serviceFee = Math.min(fees.feeMax, Math.max(fees.feeMin, pct(afterDiscount, fees.feeBp)));
  const vat = pct(afterDiscount + serviceFee, fees.vatBp);
  const payable = Math.floor((afterDiscount + serviceFee + vat + 50) / 100) * 100;

  // Net per seat: split the discount by largest remainder; ties go to the earlier seat
  const shares = lines.map((l, i) => ({
    i,
    share: subtotal ? Math.floor((discount * l.afterEarlyBird) / subtotal) : 0,
    rest: subtotal ? (discount * l.afterEarlyBird) % subtotal : 0,
  }));
  let left = discount - sum(shares.map((s) => s.share));
  for (const s of [...shares].sort((a, b) => b.rest - a.rest || a.i - b.i)) if (left-- > 0) s.share++;
  lines.forEach((l, i) => (l.net = l.afterEarlyBird - shares[i].share));

  return { lines, gross, earlyBird, subtotal, discount, discountCode: best?.code ?? null, serviceFee, vat, payable };
}

// Refund for one seat: the first tier whose minimum hours before the event is met
export function refundFor(net: number, at: Date, startsAt: Date, tiers: { minHours: number; percentBp: number }[]) {
  const hours = (startsAt.getTime() - at.getTime()) / 3_600_000;
  const tier = [...tiers].sort((a, b) => b.minHours - a.minHours).find((t) => hours >= t.minHours);
  return tier ? pct(net, tier.percentBp) : 0;
}
