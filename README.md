# Live Event Ticketing Platform

Seat holds, pricing, a fake payment gateway, a live seat map and organizer reports, built for the DevsStream full stack assessment.

- **Backend** (`Backend/`): Node.js 22, Express 4, TypeScript (strict), Prisma 6, PostgreSQL 16, Redis 7 (BullMQ jobs, Socket.IO adapter), Zod.
- **Frontend** (`Frontend/`): Next.js 16, React 19, TypeScript (strict), Mantine 9, Socket.IO client.

> **AI use:** This project was built with help from an AI coding assistant (Claude), with the company's permission, given on the condition that I can explain every line.

## Run it

```bash
docker compose up --build
```

This starts PostgreSQL, Redis, the API (:5000), the worker and the web app (http://localhost:3000). The API applies the migrations and loads the seed venue (`Backend/seed/venue.json`) on start.

| Role | Email | Password |
| --- | --- | --- |
| Customer | customer@test.com | customer123 |
| Customer | customer2@test.com | customer123 |
| Organizer | organizer@test.com | organizer123 |

Large report data (200,000 paid bookings on "Large Test Event"):

```bash
docker compose exec api node dist/scripts/bigdata.js
```

### Tests

The tests run against a real PostgreSQL and Redis (database `tickets_test`, created automatically):

```bash
docker compose up -d db redis
cd Backend && npm install && npm test
```

| File | Covers |
| --- | --- |
| `test/pricing.test.ts` | TC-08 to TC-13 (exact amounts) |
| `test/holds.test.ts` | TC-01 to TC-07, TC-14, TC-15. TC-05 sends 50 parallel holds; TC-06 and TC-07 repeat 20 times |
| `test/payments.test.ts` | TC-16 to TC-19, the Appendix C signature, amount mismatch, late payment with free seats |
| `test/access.test.ts` | TC-20 over HTTP, other organizer's event, Idempotency-Key required |
| `test/reports.test.ts` | TC-22 query count for 10 and 100 rows; days with no sales |

TC-21 (two browsers, one offline) was checked by hand; see [What is unfinished](#what-is-unfinished).

### Local development without Docker for the apps

```bash
docker compose up -d db redis
cd Backend && cp .env.example .env   # fill JWT_SECRET and WEBHOOK_SECRET
npm install && npm run migrate && npm run seed
npm run dev        # API on :5000
npm run worker     # in a second terminal
cd ../Frontend && npm install && npm run dev   # :3000
```

## Architecture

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

- The browser never confirms a payment. The pay page asks the API to queue a webhook. The worker signs it (HMAC-SHA256 over `{timestamp}.{raw body}`) and posts it to `/api/v1/webhooks/payment`, retrying up to 5 times with growing delays and a fresh signature each time.
- Every seat change bumps `Event.seq` in the same transaction and is published through Redis to the Socket.IO room `event:<id>`. Clients reload the map when they see a gap in `seq` or reconnect (D6).
- All time rules read `clock.now()` (`Backend/src/lib/clock.ts`). Tests set it to reproduce Section 9.
- Sections, rows, prices, hold length, seat limit, fees, promotions and refund tiers are rows in the database, loaded from `seed/venue.json`. The engine and the UI contain no section names or prices. To load another venue, run `npm run seed -- path/to/venue.json`.

### Code layout

```
Backend/src/
  config.ts                  the only file that reads process.env
  lib/                       db (transactions, row locks), redis (queue, publish), auth, http, clock
  modules/pricing/           priceBooking(), refundFor(): pure, integer poisha
  modules/holds/             createHold(), lonely-seat rule
  modules/payments/          webhook, state transitions, tickets, expiry sweep, fake gateway
  modules/bookings/          booking view, my bookings, cancel with refund
  modules/events/            event detail, seat map snapshot
  modules/reports/           daily revenue, sections, booking list
  scripts/                   seed, bigdata (200k bookings), answers (ANSWERS.md)
  server.ts, worker.ts
Frontend/app/                events/[id] seat map · bookings/[id] checkout or my booking · bookings · organizer
```

## Database schema

Money is integer poisha (1 BDT = 100 poisha). Times are `timestamptz`. Full schema: `Backend/prisma/schema.prisma`; raw indexes in `Backend/prisma/migrations/`.

| Table | Purpose | Constraints and indexes |
| --- | --- | --- |
| `User` | customers and organizers | unique `email`; trigram GIN on `email` (booking search) |
| `Event` | start time, hold minutes, seat limit, fee and VAT rates, `seq` | unique `name` |
| `Section` | name and price per event | unique (`eventId`, `name`) |
| `SeatRow` | a row; the unit that hold transactions lock | unique (`eventId`, `label`) |
| `Seat` | seat number and label, e.g. `C-7` | unique (`rowId`, `number`) |
| `Promotion` | early bird, group, coupon: percent, sections, min seats, min subtotal, cap, end time, priority | — |
| `RefundTier` | minimum hours before the event, refund percent | — |
| `Booking` | holder, status, prices fixed at hold time, payment ref | unique (`userId`, `idempotencyKey`); unique `paymentRef`; (`eventId`, `id`) for keyset pages; (`status`, `expiresAt`) for the sweep; (`eventId`, `status`); partial (`eventId`, `paidAt`) INCLUDE (`payable`) WHERE paid |
| `BookingSeat` | one seat of a booking: price, early bird, net, refund, `active` | **partial unique (`eventId`, `seatId`) WHERE `active`**, so no seat can have two live bookings; partial (`eventId`, `sectionId`) WHERE `active`; partial (`eventId`, `cancelledAt`) INCLUDE (`sectionId`, `refund`) |
| `Ticket` | one per booking seat | unique `bookingSeatId`, unique `code` |
| `WebhookEvent` | every verified delivery, raw body, outcome; never deleted | index on `paymentRef` |

## Sign-in: JWT in localStorage

The API issues an HS256 JWT on login. The browser keeps it in `localStorage` and sends it as `Authorization: Bearer` on REST calls and in the Socket.IO handshake (`auth.token`). The API reads the user's role from the database on every request, so a changed role applies at once. I chose a bearer token because the WebSocket goes straight to the API on another port, where a cookie set through the Next.js proxy is awkward to share, and one token works for both channels. The cost is that a script injected into the page could read it; a production version would use a short-lived token plus an httpOnly refresh cookie.

## Access control

- Customers see only their own bookings; anyone else's answers 404. The event organizer can also open a booking.
- Report endpoints need the organizer role (a customer gets 403) and return 404 for another organizer's event.
- The WebSocket handshake rejects connections without a valid token, and `join` checks the event exists.
- Holds are limited per account in Redis (`HOLDS_PER_MINUTE`, default 10).
- Secrets come from the environment. `Backend/.env.example` lists the names. `docker-compose.yml` has local development defaults only.

## Trade-offs

- **Row locks plus a constraint** (D1) instead of SERIALIZABLE: holds on the same row wait for each other, which is fine for 6-seat bookings; different rows still run in parallel.
- **`Event.seq` is one hot row** per event. It gives clients a strict order for free, but it serialises seat changes across the whole event (D7 has the fix).
- **The fake gateway lives in the API and worker**, not a separate service, to keep the setup small.
- **Payment failure keeps the hold**, so the customer can try again until the timer ends.
- **Prices are fixed at hold time** and stored on the booking, so later promotion changes never change what an existing hold costs.

## What is unfinished

- TC-21 is verified by hand (two tabs, one change, the other updated with no reload), not by an automated browser test. The offline-and-reconnect path reloads on `connect`, but I did not test it under a real 30-second network cut.
- No end-to-end browser tests; WCAG AA contrast was checked by eye, not with an audit tool.
- Bonus items not done: GitHub Actions, live demo, waiting list.
- `REFUND_DUE` bookings are listed for the organizer, but there is no button to mark the refund as paid.

## Hours spent

*(fill in)*

## Other documents

[DECISIONS.md](DECISIONS.md) · [ANSWERS.md](ANSWERS.md) · [PERFORMANCE.md](PERFORMANCE.md) · [REVIEW.md](REVIEW.md) · seat map screenshots in [docs/](docs/)
