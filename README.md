# Live Event Ticketing

This is my submission for the DevsStream full stack assessment. It covers seat holds with a timer, pricing with promotions and coupons, a fake payment gateway that talks to the backend through signed webhooks, a seat map that updates live, and a reports dashboard for organizers.

The backend is in `Backend/` (Node 22, Express, TypeScript, Prisma, PostgreSQL 16, Redis with BullMQ and Socket.IO). The frontend is in `Frontend/` (Next.js 16, React 19, Mantine).

## Running it

```bash
docker compose up --build
```

That brings up Postgres, Redis, the API on :5000, the background worker and the web app on http://localhost:3000. The API runs the migrations and loads the seed venue (`Backend/seed/venue.json`) when it starts, so there's nothing else to do.

Accounts you can log in with:

| Role | Email | Password |
| --- | --- | --- |
| Customer | customer@test.com | customer123 |
| Customer | customer2@test.com | customer123 |
| Organizer | organizer@test.com | organizer123 |

If you want to try the reports with a lot of data, this creates a "Large Test Event" with 200,000 paid bookings (it takes a few seconds):

```bash
docker compose exec api node dist/scripts/bigdata.js
```

### Tests

The tests use a real Postgres and Redis rather than mocks, because most of the interesting bugs here only show up with real locks. They create their own `tickets_test` database.

```bash
docker compose up -d db redis
cd Backend && npm install && npm test
```

| File | What it checks |
| --- | --- |
| `test/pricing.test.ts` | TC-08 to TC-13, down to the exact poisha |
| `test/holds.test.ts` | TC-01 to TC-07, TC-14, TC-15. TC-05 fires 50 holds at once, TC-06 and TC-07 are repeated 20 times |
| `test/payments.test.ts` | TC-16 to TC-19, the Appendix C signature, amount mismatch, a late payment when the seats are still free |
| `test/access.test.ts` | TC-20 over HTTP, another organizer's event, missing Idempotency-Key |
| `test/reports.test.ts` | TC-22 (query count stays the same for 10 and 100 rows), days with no sales |

TC-21 I checked by hand. More on that below.

### Without Docker for the apps

```bash
docker compose up -d db redis
cd Backend && cp .env.example .env   # set JWT_SECRET and WEBHOOK_SECRET
npm install && npm run migrate && npm run seed
npm run dev        # API on :5000
npm run worker     # in another terminal
cd ../Frontend && npm install && npm run dev   # :3000
```

## How it fits together

```mermaid
flowchart LR
  B[Browser] -- REST /api/v1 --> W[Next.js :3000]
  W -- proxy --> A[Express API :5000]
  B <-- WebSocket, seat changes with seq --> A
  A -- SQL, row locks --> P[(PostgreSQL)]
  A -- jobs, seat events --> R[(Redis)]
  R -- jobs --> K[Worker]
  K -- signed webhook --> A
  K -- tickets, expiry sweep --> P
```

A few things worth knowing:

- The browser never marks a booking as paid. The pay page only asks the API to queue a payment. The worker then signs a webhook (HMAC-SHA256 over `{timestamp}.{raw body}`) and posts it back to `/api/v1/webhooks/payment`. If that fails it retries up to 5 times with a growing delay, signing again each time.
- Every seat change bumps a counter on the event (`Event.seq`) in the same transaction, and the change is pushed through Redis to the Socket.IO room for that event. If a client notices it skipped a number, or it reconnects, it just reloads the whole map. That was simpler than trying to replay missed events.
- Anything to do with time goes through `clock.now()` in `Backend/src/lib/clock.ts`. That's how the tests can jump to the dates in Section 9.
- Sections, prices, hold length, seat limits, fees, promotions and refund tiers all live in the database. None of it is hardcoded, so a different venue is just a different JSON file: `npm run seed -- path/to/venue.json`.

### Where things are

```
Backend/src/
  config.ts           only place that reads process.env
  lib/                db (transactions, row locks), redis, auth, http helpers, clock
  modules/pricing/    priceBooking() and refundFor(), plain functions, integer poisha
  modules/holds/      createHold() and the lonely-seat rule
  modules/payments/   webhook, status changes, tickets, expiry sweep, fake gateway
  modules/bookings/   booking page, my bookings, cancel with refund
  modules/events/     event details, seat map snapshot
  modules/reports/    daily revenue, sections, booking list
  scripts/            seed, bigdata, answers
  server.ts, worker.ts
Frontend/app/         events/[id] seat map, bookings/[id] checkout or booking, bookings, organizer
```

## Database

All money is stored as integer poisha (100 poisha = 1 BDT) so there's no float rounding anywhere. Times are `timestamptz`. The full schema is in `Backend/prisma/schema.prisma`, and the partial indexes Prisma can't express are in the SQL migrations.

| Table | What it holds | Constraints and indexes |
| --- | --- | --- |
| `User` | customers and organizers | unique `email`, trigram GIN index on `email` for the booking search |
| `Event` | start time, hold minutes, seat limit, fee and VAT, `seq` | unique `name` |
| `Section` | name and price | unique (`eventId`, `name`) |
| `SeatRow` | one row of seats, which is what a hold locks | unique (`eventId`, `label`) |
| `Seat` | seat number and label like `C-7` | unique (`rowId`, `number`) |
| `Promotion` | early bird, group discount, coupons: percent, sections, min seats, min subtotal, cap, end time, priority | |
| `RefundTier` | hours before the event and refund percent | |
| `Booking` | who, status, prices locked at hold time, payment ref | unique (`userId`, `idempotencyKey`), unique `paymentRef`, (`eventId`, `id`) for paging, (`status`, `expiresAt`) for the sweep, (`eventId`, `status`), partial (`eventId`, `paidAt`) INCLUDE (`payable`) for paid ones |
| `BookingSeat` | one seat in a booking: price, early bird, net, refund, `active` | **partial unique (`eventId`, `seatId`) WHERE `active`**, which is what really stops a double sale; partial (`eventId`, `sectionId`) WHERE `active`; partial (`eventId`, `cancelledAt`) INCLUDE (`sectionId`, `refund`) |
| `Ticket` | one per paid seat | unique `bookingSeatId`, unique `code` |
| `WebhookEvent` | every verified webhook with its raw body and what happened; never deleted | index on `paymentRef` |

## Login

Login returns a JWT. The frontend keeps it in `localStorage` and sends it as a Bearer token, both on API calls and in the Socket.IO handshake. The API looks up the user's role in the database on every request instead of trusting the token, so if a role changes it takes effect immediately.

I went with a bearer token mainly because the WebSocket connects straight to the API on a different port, and sharing a cookie set through the Next.js proxy with that got messy. One token for both was simpler. The downside is that an injected script could read it. For a real product I'd use a short-lived access token with an httpOnly refresh cookie.

## Who can see what

- A customer only sees their own bookings. Anyone else's booking returns 404, so you can't even tell it exists. The organizer of the event can open bookings for it.
- Reports need the organizer role (customers get 403), and another organizer's event returns 404.
- The WebSocket refuses connections without a valid token, and joining a room checks the event is real.
- Holds are rate limited per account in Redis (`HOLDS_PER_MINUTE`, 10 by default).
- Secrets come from environment variables. `Backend/.env.example` has the names. The values in `docker-compose.yml` are only local dev defaults.

## Trade-offs

- **Row locks plus a unique index instead of SERIALIZABLE.** Two holds on the same row wait for each other, which is fine when a booking is at most 6 seats. Holds on different rows still run in parallel. The partial unique index is there as a backstop in case the locking logic is ever wrong.
- **`Event.seq` is a single hot row per event.** It gives every client a strict order of changes for free, but it means all seat changes for one event go through that one row. DECISIONS.md (D7) has how I'd split it if that became a problem.
- **The fake gateway lives inside the API and worker** instead of being its own service. It kept the setup smaller.
- **A failed payment doesn't release the hold.** The customer can try again until the timer runs out.
- **Prices are fixed when the hold is made** and saved on the booking, so editing a promotion later never changes what someone already holding seats will pay.

## What's not finished

- TC-21: I opened two tabs, changed a seat in one and watched the other update without a reload. The reconnect path reloads the map on `connect`, but I never tested it with a real 30-second network drop, and there's no automated browser test for it.
- No end-to-end browser tests. I checked contrast by eye, not with an audit tool.
- I didn't do the bonus items: GitHub Actions, a live demo and the waiting list.
- `REFUND_DUE` bookings show up for the organizer, but there's no button yet to mark a refund as paid.

## Hours spent

About 9 hours.

## Other docs

[DECISIONS.md](DECISIONS.md), [ANSWERS.md](ANSWERS.md), [PERFORMANCE.md](PERFORMANCE.md), [REVIEW.md](REVIEW.md). Seat map screenshots are in [docs/](docs/).
