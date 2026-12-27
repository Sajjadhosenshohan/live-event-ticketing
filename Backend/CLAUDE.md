# Ticketing Backend

Express 4, TypeScript, Prisma 6 on PostgreSQL 16, Redis (BullMQ, Socket.IO adapter), Zod 3, JWT.

## Commands

Run from `Backend/` with Node 22. Needs `docker compose up -d db redis`.

- `npm run dev` / `npm run worker`: API on :5000 and the background worker
- `npm test`: Vitest against the `tickets_test` database (created and migrated automatically)
- `npm run typecheck`, `npm run build`
- `npm run seed`, `npm run bigdata` (200,000 bookings), `npm run answers` (use a separate `DATABASE_URL`: it wipes bookings)

## Layout

`modules/<name>/<name>.routes.ts → <name>.service.ts`. Routes parse input with Zod (`parse`) and wrap the service call in `handle()`, which writes the envelope. Services never touch `req`/`res`.

## Rules

- Money is integer poisha; percentages are basis points through `pct()`. Never use floats for money.
- Time comes from `clock.now()`, never `new Date()` in a rule. Tests set the clock.
- Section names, prices, limits and promotions come from the database. Never hardcode them.
- Any write that changes seat state runs in `transaction()`, locks rows with `lockRows()` (booking row first when there is one), bumps `seq` with `bumpSeq()`, and publishes with `publishSeats()` after commit.
- Booking status changes go through `move()`, which allows only the transitions in `allowedFrom`.
- Throw `ApiError(status, message, details?)` for expected failures. Someone else's booking is 404, not 403.
- Only `src/config.ts` reads `process.env`; add new settings there and to `.env.example`.
- Schema changes: edit `schema.prisma` and add a SQL migration in `prisma/migrations/` (partial indexes are raw SQL).
- `.env` is local only; the old NotePulse settings are in `.env.notepulse.bak`. Never print or commit either.
