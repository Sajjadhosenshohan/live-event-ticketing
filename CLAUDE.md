# Live Event Ticketing (DevsStream assessment)

Seat holds, pricing, fake payments, live seat map, organizer reports. Two npm projects in one repository. Overview, schema and decisions: [README.md](README.md), [DECISIONS.md](DECISIONS.md).

- `Backend/`: Express + TypeScript + Prisma + PostgreSQL + Redis, API on :5000 and a worker. Rules in [Backend/CLAUDE.md](Backend/CLAUDE.md).
- `Frontend/`: Next.js + Mantine web app on :3000. Rules in [Frontend/CLAUDE.md](Frontend/CLAUDE.md).

For a change that touches both, do the backend first, then `Frontend/lib/types.ts`, then the screen.

## Run

`docker compose up --build` starts everything. For development: `docker compose up -d db redis`, then `npm run dev` and `npm run worker` in `Backend/`, `npm run dev` in `Frontend/`. The system Node is 18; run `nvm use 22` first. Docker needs `sudo` on this machine.

## How the two sides link

The browser calls `/api/v1/*` on :3000; `Frontend/next.config.ts` forwards it to `BACKEND_URL`. The WebSocket goes straight to the API (`NEXT_PUBLIC_WS_URL`). Every response is `{ success, message, meta, result }`; errors add `details`.

## Before finishing

Run `npm run typecheck` in each app you changed, and `npm test` in `Backend/` (needs db and redis up).

## Commits

Small local commits with short plain messages, no co-author line. Do not push.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
