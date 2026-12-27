# Performance

Measured on the `npm run bigdata` event: 220,000 seats, 200,000 paid bookings, 4,000 cancelled seats.
PostgreSQL 16 in Docker on a laptop. Times are full HTTP round trips (`curl -w %{time_total}`, three runs each).

| Endpoint | Before | After | SQL statements per request |
| --- | --- | --- | --- |
| `GET /reports/events/2/daily?from=2026-11-01&to=2026-12-31` | 125–200 ms | 125–200 ms (unchanged) | 3 (auth user, own event, report) |
| `GET /reports/events/2/sections?from=…&to=…` | **400–455 ms** | **85–96 ms** | 3 |
| `GET /reports/events/2/bookings?limit=10` | 8 ms | 8 ms | 3 |
| `GET /reports/events/2/bookings?limit=100` | 10 ms | 10 ms | 3 |
| `GET /reports/events/2/bookings?email=bulk123` | 23 ms | 21 ms | 3 |

The statement count is the same for 10 and 100 rows: `test/reports.test.ts` (TC-22) counts the statements Prisma sends.

## The slowest query: seats sold and refunds per section

Full plans: [Backend/perf/sections-before.txt](Backend/perf/sections-before.txt) and [Backend/perf/sections-after.txt](Backend/perf/sections-after.txt).

### Before: 272 ms in the database

```
Hash Join  (actual time=79.274..193.094 rows=100000 loops=2)
  Hash Cond: (s_1."rowId" = r_1.id)
  ->  Parallel Hash Join  (actual time=78.738..172.227 rows=100000 loops=2)
        Hash Cond: (bs."seatId" = s_1.id)
        ->  Parallel Hash Join  (actual time=39.127..90.183 rows=100000 loops=2)
              Hash Cond: (bs."bookingId" = b.id)
              ->  Parallel Seq Scan on "BookingSeat" bs  (rows=100000 loops=2)
              ->  Parallel Hash  ->  Parallel Seq Scan on "Booking" b  (rows=100000 loops=2)
        ->  Parallel Hash  ->  Parallel Seq Scan on "Seat" s_1  (rows=110079 loops=2)
  ->  Hash  ->  Seq Scan on "SeatRow" r_1  (rows=2212)
Execution Time: 272.443 ms
```

Every one of the 200,000 booking seats was joined to its booking (for the status), then to the seat, then to the row, only to learn its section. That is three hash joins over 200,000 rows.

### What changed (migration `0002_section_on_booking_seat`)

1. `BookingSeat.sectionId` is copied from the seat's row when the hold is created. A seat never changes section, so the copy cannot go stale.
2. Partial index `("eventId", "sectionId") WHERE active` counts active seats per section with an index-only scan.
3. "Sold" = active seats minus active seats of bookings that are not paid yet (`HELD`, `AMOUNT_MISMATCH`). Those are few and found through the new index `Booking ("eventId", status)`. The big join to `Booking` is gone.
4. Partial covering index `("eventId", "cancelledAt") INCLUDE ("sectionId", refund) WHERE "cancelledAt" IS NOT NULL` answers refunds in a date range with an index-only scan.
5. `VACUUM ANALYZE` after the bulk load sets the visibility map, so index-only scans do not visit the table.

### After: 67 ms in the database

```
->  Parallel Index Only Scan using "BookingSeat_active_by_section" on "BookingSeat"  (actual time=0.043..5.290 rows=65333 loops=3)
->  Index Only Scan using "BookingSeat_refunds" on "BookingSeat" "BookingSeat_1"  (actual time=0.021..0.557 rows=4000 loops=1)
Execution Time: 66.780 ms
```

Most of the remaining 44 ms is counting the 220,000 seats per section (`Seat` joined to `SeatRow`). That count only changes when the venue changes, so a stored `Section.seatCount` would remove it; it was not needed to meet the 300 ms target.

## Booking list (C4)

`OFFSET 100000` makes PostgreSQL walk and throw away 100,000 index entries before returning 20, so page 5,000 costs 5,000 times page 1, even with an index. The list uses keyset pagination instead: `WHERE id < :last_id ORDER BY id DESC LIMIT 21` on the `Booking ("eventId", id)` index. Every page costs the same. The 21st row only tells the client that there is a next page. Email search uses a trigram GIN index (`pg_trgm`) on `User.email`, so `ILIKE '%part%'` does not scan every user.

## Revenue per day

`Booking ("eventId", "paidAt") INCLUDE (payable) WHERE "paidAt" IS NOT NULL` lets the daily query read only the index. The date range is turned into two Dhaka-midnight instants, so the index range scan works, and `generate_series` adds the days with no sales.
