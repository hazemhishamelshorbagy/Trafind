# Trafind

Crypto trading research platform (Binance, currently `SOLUSDT` only). It
collects and repairs candles, computes indicators, backtests strategies, and
runs simulated paper-trading accounts for Spot and USDⓈ-M Futures. There is no
live order execution. The goal is to grow it into a multi-symbol, Spot +
Futures trading bot, gated by out-of-sample evidence before real money.

## Workspace (pnpm + Turborepo, ESM, TypeScript strict)

| Path | Role |
| --- | --- |
| `packages/database` | Prisma 7 schema, migrations, generated client (`src/generated/prisma`, committed), repositories |
| `apps/worker` | Binance REST/WebSocket clients, gap repair, indicators (`src/quantative`), backtesting, paper trading, scheduler |
| `apps/api` | Express 5 + Zod API, bearer auth, CORS allowlist, in-memory rate limit |
| `apps/web` | Next.js 16 dashboard, password login, server-side proxy (BFF) to the API |

Build order matters: `database` → `worker` → `api`. The API imports backtesting
code from `@trafind/worker/backtesting/*`, which resolves to the worker's
`dist/`, so build the worker before running or typechecking the API.

Use pnpm only (root `pnpm-lock.yaml`). Do not add `package-lock.json` or nested
lockfiles/workspace files.

Next.js here is newer than most training data: read `apps/web/AGENTS.md` and
the docs in `node_modules/next/dist/docs/` before changing `apps/web`.

## Trading-logic rules (do not break)

- **No lookahead.** A signal computed on candle `i` may use only candles
  `0..i` and executes at candle `i+1`'s open.
- **Costs always on.** Every simulated fill applies fee and slippage; Futures
  positions pay funding at 00/08/16 UTC.
- **Stops that gap fill at the open**, not at the stop price.
- **One code path.** Backtest, paper, and (future) live trading must share the
  same strategy, risk, and fill logic. Don't fork a second implementation.
- **Data readiness gates trading.** Paper trading stays disabled while the
  initial 30-day history has gaps.
- Paper Futures accounts are 1x isolated margin; changing leverage requires
  liquidation-math tests.
- `docs/audit-correctness.md` records the current verified behavior; update it
  when fill, risk, or sizing semantics change.

## Commands

See the `run-tests` and `db-migration` skills in `.claude/skills/` for details.

```sh
pnpm install
pnpm --filter @trafind/database generate
pnpm --filter @trafind/database build
pnpm --filter @trafind/worker build
pnpm --filter @trafind/worker test          # offline worker suite
pnpm --filter @trafind/api test:security    # node --test
pnpm --filter @trafind/api dev
pnpm --filter @trafind/worker dev
pnpm --filter @trafind/web dev
```

## Environment

- `packages/database/.env`: `DATABASE_URL` (PostgreSQL 15+). The database
  client loads this file itself and **throws at import** if `DATABASE_URL` is
  unset, so anything importing `@trafind/database` needs it defined.
- `apps/api/.env`: `PORT`, `API_AUTH_TOKEN` (required in production),
  `CORS_ORIGIN`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`.
- `apps/worker/.env`: optional `SYMBOL` (only `SOLUSDT` is accepted today).
- `apps/web/.env.local`: `TRAFIND_API_BASE_URL`, `API_AUTH_TOKEN`,
  `DASHBOARD_PASSWORD`, `DASHBOARD_SESSION_SECRET` (32+ bytes),
  `DASHBOARD_ORIGIN` (required in production), `DASHBOARD_TRUST_PROXY`.

## Safety

- Never commit `.env` files, API keys, or tokens; never print their values.
- Exchange API keys, when added, must be trade-only (no withdrawal) and
  IP-restricted.
- Any change to order placement or position state needs idempotent order IDs
  and reconciliation against the exchange before it ships.

## Conventions

- ESM with `.js` extensions in relative imports (NodeNext resolution).
- Files start with a short `What:` / `Why:` header comment.
- Validate external input with Zod at the API boundary.
- `packages/database/.{agents,claude,cursor,devin}/skills/prisma-8` targets
  Prisma **8** and does not apply here (this repo uses Prisma 7 with
  `schema.prisma`).
