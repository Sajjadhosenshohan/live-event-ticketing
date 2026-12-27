# Ticketing Frontend

Next.js 16 (App Router), React 19, TypeScript, Mantine 9, Axios, Socket.IO client.

@AGENTS.md

## Commands

Run from `Frontend/` with Node 22. The backend must be running on :5000.

- `npm run dev`: start on :3000
- `npm run typecheck`, `npm run build`

## Structure

- `app/page.tsx` events · `app/events/[id]` seat map · `app/bookings/[id]` checkout (HELD) or my booking · `app/bookings` list · `app/organizer` dashboard
- `components/`: `Shell` (header and role gate), `AuthForm`, `SeatButton`, `PriceBreakdown`
- `lib/api.ts`: axios instance, `get`/`post`, `failure()`, `bdt()`, `when()`
- `lib/useLiveSeats.ts`: seat map snapshot plus WebSocket updates with seq gap detection
- `lib/useServerTime.ts`: countdowns follow the server clock, not the browser's
- `lib/types.ts`: must match the backend responses

## Rules

- Call the backend only through `lib/api.ts`, with paths relative to `/api/v1`.
- Money arrives in poisha; show it with `bdt()`. Times in Asia/Dhaka with `when()`.
- Every screen has loading, empty, error, and (where it applies) reconnecting and expired states.
- Seat state is never colour alone: keep the symbol and the aria-label.
- Build UI from Mantine components. Components using hooks start with `"use client"`.
- Role gates in `Shell` are for display only; the backend enforces access.
