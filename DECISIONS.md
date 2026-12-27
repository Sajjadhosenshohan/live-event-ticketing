# Decisions

> Draft written with AI help. Rewrite each answer in your own words before submitting; the brief asks for that, and the reviewers will ask about each one live.

## Checkpoints

### C1. Locking only the requested seats

E-1, E-2 and E-4, E-5 do not overlap, so seat locks never make one request wait for the other. Each request checks the lonely-seat rule against the row as it was before the other one committed. Each sees E-3 with one free neighbour and passes, so both commit and E-3 ends up alone. The rule depends on the neighbours, so the lock must cover everything the rule reads: the whole row. The hold locks every `SeatRow` the selection touches with `SELECT … FOR UPDATE`, in id order, so two holds on the same row run one after the other and never deadlock (TC-06, TC-07).

### C2. Why money in a float is risky, and TC-11 by hand

A float cannot store 0.1 or 0.05 exactly, so sums drift by tiny amounts. Half-up rounding then goes wrong at exactly the .5 boundaries the rules care about (2.675 is stored as 2.67499…). All money is integer poisha and every percentage is in basis points, rounded with `floor((amount × bp + 5000) / 10000)`. TC-11 (H-1 to H-4, Z), in poisha:

- Subtotal after early bird 448,800; group 8% = 35,904 → 412,896 after the discount.
- Service fee: 412,896 × 250 / 10,000 = 10,322.4 → **10,322** (103.22), inside the 40 to 150 BDT range.
- VAT: (412,896 + 10,322) × 500 / 10,000 = 423,218 × 0.05 = 21,160.9 → **21,161** (211.61).
- Payable: 412,896 + 10,322 + 21,161 = 444,379 (4,443.79) → **4,444**.

### C3. Crash after committing the payment

The payment transaction committed, so the booking is PAID and its seats are sold. The gateway got no 2xx, so it retries with the same `event_id`, a new timestamp and a new signature. The retry passes verification, is stored as a new `WebhookEvent` row, locks the booking, sees PAID and records "already paid". It queues the ticket job again, because the handler queues it on every delivery of a paid booking, then answers 200. If the gateway never retried, the worker's sweep (every 5 seconds) finds paid bookings with active seats and no ticket, and queues them. The ticket job is safe to run any number of times: `Ticket.bookingSeatId` is unique and the insert skips duplicates.

### C4. Page 5,000 of the booking list

See [PERFORMANCE.md](PERFORMANCE.md#booking-list-c4). In short: OFFSET reads and discards every row before the page, so its cost grows with the page number. Keyset pagination (`WHERE id < last_id`) costs the same on every page.

## Decision points

### D1. How the database makes a double sale impossible

A mix of row locks and a constraint. Holds and late payments lock the affected `SeatRow` rows `FOR UPDATE` in id order. Under that lock, expired holds are released and the taken and lonely checks run. The final guarantee is the partial unique index `BookingSeat ("eventId", "seatId") WHERE active`: even a bug in the checks cannot leave two active bookings on one seat, because the insert fails. I rejected SERIALIZABLE isolation. Under 50 parallel requests it turns most of them into serialization failures that need a retry loop, and it still needs a constraint as the real guard. An exclusion constraint on hold time ranges does not work either: "expired" depends on the current time, and a constraint cannot use `now()`.

### D2. Two free seats left side by side, customer wants one

Allowed. If the row would have at most one free seat after the selection, the lonely-seat rule does not apply (`lonely.ts`). Blocking it would make the last pair sellable only to a group of exactly two. Leaving one seat in a row is a smaller loss than leaving two unsold. TC-02 and TC-03 still fail, because those rows have many other free seats.

### D3. Payment succeeds one minute after the hold expired

The webhook locks the booking, then the rows, and releases expired holds. If no other booking holds the seats, it reactivates them and the booking becomes PAID; the customer sees their tickets. If someone else holds or bought them, the new owner keeps them. The late booking moves to REFUND_DUE with the reason in `problem`, which the organizer sees in the booking list. The customer sees that the payment came after the hold ended and that a full refund is due. The webhook event is stored either way, so nothing is lost.

### D4. Booking states and transitions

| From | To | When |
| --- | --- | --- |
| HELD | PAID | success webhook with the right amount, seats still ours |
| EXPIRED | PAID | late success, seats still free (re-claimed) |
| HELD | EXPIRED | the worker's sweep after the hold time |
| HELD, EXPIRED | REFUND_DUE | late success, seats sold to someone else |
| HELD, EXPIRED | AMOUNT_MISMATCH | webhook amount differs from the payable |
| PAID | CANCELLED | every seat cancelled |

Each move is one statement: `UPDATE "Booking" SET status = $to WHERE id = $id AND status IN ($allowedFrom)` (`move()` in `payments.service.ts`). It runs while the booking row is locked. Zero rows updated means the move was illegal or already done, and nothing changes. That is how a `payment.failed` after `payment.succeeded` leaves the booking PAID (TC-17).

### D5. Seat map design

On a phone the first decision is price, so the map opens with one chip per section: name, price and seats left. Each chip jumps to its section. The stage comes next, then the sections in price order. Each row scrolls sideways inside its section card, so the page itself never scrolls sideways at 360 px. Seats are 30 px buttons. State is shown by symbol and border as well as colour: a number for free, ✓ for selected, a clock with a dashed border for held, ✕ for sold. Every seat has a full label for screen readers ("C-5, ৳2,250.00, available"). A bar fixed to the bottom shows the selection, its total, the coupon box and the Hold button. *(Add here one idea you tried and dropped, in your own words.)* Screenshots: [docs/seatmap-mobile.jpg](docs/seatmap-mobile.jpg), [docs/seatmap-desktop.jpg](docs/seatmap-desktop.jpg).

### D6. 20 missed WebSocket messages

Every seat change bumps `Event.seq` in the same transaction and broadcasts `{seq, seats}` after commit. The browser keeps the last seq it applied. A message whose seq is not last + 1 means some were missed, so the browser reloads the whole map from `GET /events/:id/seats`. That endpoint returns the seats and the seq from one snapshot. A reconnect also triggers a reload, so missed messages are never replayed one by one; the snapshot replaces them. Hold expiry needs no message at all: each held seat carries its expiry time, and the map compares it with the server time.

### D7. 20,000 people open the seat map in the same minute

First to break: every page load and every reconnect runs the seat map query, and the API's 20 database connections queue up. Next, every hold on the event updates the single `Event` row for `seq`, so holds on different rows also wait for each other. In order, I would:

1. Cache the seat map snapshot in Redis, keyed by `seq`. Only the first reader after a change hits PostgreSQL.
2. Put PgBouncer in front of PostgreSQL and run several API instances. The Socket.IO Redis adapter already lets them share rooms.
3. Batch broadcasts to every 100 ms per event, so a burst of holds is one message per socket.
4. Add a waiting room that admits customers to the map at a steady rate when demand exceeds seats.
5. Move `seq` to a Redis counter per event, to remove the hot row, keeping the per-row locks for correctness.
