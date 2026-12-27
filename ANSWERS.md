# Answers

Every number below is printed by the real code:

```bash
docker compose up -d db redis
cd Backend && DATABASE_URL=postgresql://tickets:tickets@localhost:5432/tickets_answers npx prisma migrate deploy
DATABASE_URL=postgresql://tickets:tickets@localhost:5432/tickets_answers npm run answers
```

The script ([Backend/src/scripts/answers.ts](Backend/src/scripts/answers.ts)) uses its own database. It creates the six Appendix B bookings through `createHold` with the clock set to each time, pays each one through a signed webhook, then runs the cancel and the reports.

## Q1. Payable of each booking

| Booking | Gross | Early bird | Subtotal | Discount | Service fee | VAT | Payable (BDT) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | 7,000.00 | 0.00 | 7,000.00 | 0.00 | 150.00 | 357.50 | **7,508** |
| B2 | 9,000.00 | 1,080.00 | 7,920.00 | 633.60 (group) | 150.00 | 371.82 | **7,808** |
| B3 | 3,825.00 | 459.00 | 3,366.00 | 0.00 | 84.15 | 172.51 | **3,623** |
| B4 | 3,825.00 | 0.00 | 3,825.00 | 0.00 | 95.63 | 196.03 | **4,117** |
| B5 | 8,025.00 | 0.00 | 8,025.00 | 642.00 (group) | 150.00 | 376.65 | **7,910** |
| B6 | 21,000.00 | 0.00 | 21,000.00 | 1,680.00 (group) | 150.00 | 973.50 | **20,444** |
| **Total** | | | | | | | **51,410** |

B2 entered STAGE15, but the group discount (633.60) beats the capped coupon (600.00). B3 and B4 entered STAGE15, but their subtotals are under 5,000 BDT.

## Q2. Revenue per business day (Asia/Dhaka)

| Day (Dhaka) | Bookings | Revenue (BDT) |
| --- | --- | --- |
| 2026-12-30 | 1 (B1) | 7,508 |
| 2026-12-31 | 2 (B2, B3) | 11,431 |
| 2027-01-01 | 1 (B4) | 4,117 |
| 2027-01-10 | 2 (B5, B6) | 28,354 |

Grouped by UTC date, three bookings land a day early, because Dhaka is UTC+6:

- B2, 2026-12-30T18:15Z, is 00:15 on 31 December in Dhaka.
- B4, 2026-12-31T18:00Z, is 00:00 on 1 January in Dhaka.
- B5, 2027-01-09T18:00Z, is 00:00 on 10 January in Dhaka.

## Q3. B5 step by step

B5 is D-5, D-6, D-7 (GOLD, 2,250 BDT) and H-8 (SILVER, 1,275 BDT) at 2027-01-09T18:00:00Z, which is 2027-01-10 00:00:00 in Dhaka. Amounts are in poisha.

1. Gross = 3 × 225,000 + 127,500 = 802,500 (8,025.00).
2. Early bird ended at 2027-01-01 00:00 Dhaka, so it is 0. Subtotal = 802,500.
3. Group (4 seats): 8% × 802,500 = 64,200.0 → 64,200 (642.00). STAGE15 needs the hold time to be **before** 2027-01-10 00:00 Dhaka. B5 is at exactly that instant, so it does not qualify. Discount = 64,200.
4. Service fee: 2.5% × (802,500 − 64,200 = 738,300) = 18,457.5 → half-up 18,458, above the 15,000 cap → 15,000 (150.00).
5. VAT: 5% × (738,300 + 15,000 = 753,300) = 37,665.0 → 37,665 (376.65).
6. Payable: 738,300 + 15,000 + 37,665 = 790,965 (7,909.65) → half-up to whole BDT → **7,910**.

## Q4. B2 cancels C-3 and C-4 at 2027-01-12T13:00:01Z

The event starts 2027-01-15T13:00:00Z, so the cancel is 71 h 59 min 59 s before it. That is under 72 hours but at least 24, so the **50% tier** applies.

B2's group discount of 63,360 poisha splits evenly over four equal seats (15,840 each), so each net price is 198,000 − 15,840 = 182,160 (1,821.60). The refund is 50% × 182,160 = 91,080 (910.80) per seat, **1,821.60 BDT in total**. The service fee and VAT are not refunded.

## Q5. Occupancy after Q4

| Section | Sold | Seats | Occupancy |
| --- | --- | --- | --- |
| VIP | 8 (A-1 to A-8) | 20 | 40.00% |
| GOLD | 5 (C-1, C-2, D-5, D-6, D-7) | 48 | 10.42% |
| SILVER | 7 (G-1 to G-6, H-8) | 90 | 7.78% |

## Q6. Fewest single seats sold before nobody can book one seat

**4 seats**, for example `X . . X . . X . . X . .` (X sold, . free). The script finds it by searching every arrangement reachable through legal single-seat bookings (`q6` in the script).

Why it is stuck: every free run is exactly two seats. Booking either seat of a pair leaves the other one newly alone, against a sold seat or the wall.

Why fewer is impossible: a free run of 1 is already alone, so it can be booked. A run of 3 or more can always be shortened from one end without stranding a seat. So a stuck row has only free runs of exactly 2. With k sold seats there are at most k + 1 runs, so 12 ≤ k + 2(k + 1), which gives k ≥ 10/3, so k ≥ 4.

## Q7. Signature of the second Appendix C example

```
122db64ebf4ce33508c07469890222bfa31bc97269f8592d17cc77e9f5589b88
```

HMAC-SHA256 with `whsec_fullstack_test` over `1798700300.{"event_id":"evt_1002","type":"payment.failed","payment_ref":"PAY-1002","amount":4060}`. The same `sign()` reproduces the first example's `80b3d49b…d7d4`, which `test/payments.test.ts` checks.
