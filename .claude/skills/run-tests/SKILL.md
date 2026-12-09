---
name: run-tests
description: How to run Trafind's tests and checks - which scripts are offline, which need PostgreSQL or Binance network access, required env vars, and build order. Use before running, adding, or reporting on any test in this repo.
---

# Running Trafind tests

There is no single test runner yet. Tests are a mix of `node --test` suites and
standalone `tsx` scripts that assert and exit non-zero on failure.

## 1. Prerequisites

1. `pnpm install` at the repo root.
2. `pnpm --filter @trafind/database generate` (Prisma client).
3. Build in order when anything imports across packages:
   `pnpm --filter @trafind/database build`, then
   `pnpm --filter @trafind/worker build`. The API imports the worker's `dist/`.
4. `DATABASE_URL` must be **defined** for any file that imports
   `@trafind/database`: `packages/database/src/client.ts` throws at import
   otherwise. Offline tests that stub Prisma delegates still need it set; a
   placeholder such as `postgresql://user:pass@localhost:5432/none` is enough
   for them. Never print the real value.

## 2. Offline suites (run these by default)

| Command | Covers |
| --- | --- |
| `pnpm --filter @trafind/worker test` | Strategy unit, data readiness, paper engine, paper catch-up and persistence (Prisma stubbed), Binance URL builders, data recovery, WebSocket reconnect (local `ws` server) |
| `pnpm --filter @trafind/api test:security` | CORS, bearer auth, rate limit, env validation |
| `pnpm exec tsx --test apps/api/src/tests/paper-trading-metrics.test.ts` | Paper account metric projections |
| `pnpm exec tsx --test apps/web/tests/security.test.ts` | Dashboard config, sessions, BFF route allowlist |

Other offline `tsx` scripts (no DB, no network):
`apps/worker/src/backtesting/tests/` `test-backtest-engine`,
`test-buy-and-hold-benchmark`, `test-cost-adjusted-risk`, `test-execution`,
`test-performance-analyzer`, `test-performance-json`, `test-portfolio`,
`test-risk-manager`; `apps/worker/src/services/tests/test-bollinger.ts`;
`apps/worker/src/utils/tests/test-retry.ts`. Run each with
`pnpm exec tsx <path>`.

## 3. Tests that need PostgreSQL with real candles

Run only with a real `packages/database/.env` and synced data. Prefer
`--env-file=packages/database/.env`.

- `apps/worker/src/backtesting/tests/`: `test-backtest-runner`,
  `test-ema-trend-pullback.strategy` (needs 4,320 contiguous SOLUSDT H1
  candles), `test-historical-loader`, `test-range-backtest` (`--start` /
  `--end`, hour-aligned UTC, max 180 days)
- `apps/worker/src/services/tests/`: `market-feature-tests`, `test-atr`,
  `test-bollinger-service`, `test-database-quality`, `test-macd`,
  `test-moving-averages`, `test-volatility`
- `packages/database/src/test-candle-repository.ts`

These read, and some write, the configured database. Never point them at a
production database without asking.

## 4. Tests that call Binance

`apps/worker/src/clients/tests/test-binance.ts`, `test-collector.ts`, and
`apps/worker/src/services/tests/test-websocket.ts` hit live Binance endpoints.
They can fail from network, region blocks, or rate limits; report such failures
as environmental, not as code bugs. Data-service scripts such as
`test-data-repair`, `test-historical-service`, `test-trailing-gaps` and
`test-data-quality` may also reach Binance or the DB; read the file first.

## 5. Typecheck and lint

- `pnpm --filter @trafind/database build`, `pnpm --filter @trafind/worker build`,
  `pnpm --filter @trafind/api build` (each runs `tsc`).
- `pnpm --filter @trafind/web lint` and `pnpm --filter @trafind/web build`.

## Reporting

Say which group you ran (offline / DB / network), paste the failing assertion,
and name anything you skipped and why. Do not describe a DB or network test as
passing if it was skipped.
