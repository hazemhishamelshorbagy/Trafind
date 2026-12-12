---
name: run-tests
description: How to run Trafind's tests and checks - the Vitest suites, typecheck, CI, and which manual scripts need PostgreSQL or Binance network access. Use before running, adding, or reporting on any test in this repo.
---

# Running Trafind tests

Automated tests run with **Vitest** from the repo root. Tests that need a real
database or Binance are manual `test-*.ts` scripts run with `tsx`.

## 1. Prerequisites

1. `pnpm install` at the repo root.
2. `pnpm --filter @trafind/database generate` (Prisma client).
3. Build the shared packages before tests or typechecks that import them:
   `pnpm build` (Turbo builds `database` and `trading-core` first).
4. `DATABASE_URL` must be **defined** for any file that imports
   `@trafind/database`: `packages/database/src/client.ts` throws at import
   otherwise. The Vitest config sets a placeholder for the worker and api
   projects. That placeholder also guarantees offline tests never reach a real
   database. For manual scripts, pass `--env-file=packages/database/.env`.
   Never print the real value.

## 2. Automated suites (run these by default)

| Command | Runs |
| --- | --- |
| `pnpm test` | Every Vitest project: `trading-core`, `worker`, `api`, `web` |
| `pnpm --filter @trafind/<pkg> test` | One project (`trading-core`, `worker`, `api`) |
| `pnpm typecheck` | `tsc` over sources **and** tests (Vitest does not typecheck) |
| `pnpm lint` | ESLint for `apps/web` |

- Vitest picks up `*.test.ts` only: `packages/trading-core/tests/`,
  `apps/worker/src/**`, `apps/api/src/**`, `apps/web/tests/`. Config:
  `vitest.config.ts`.
- New pure-logic tests go in `packages/trading-core/tests/` and must assert
  something. Don't write tests that only `console.log`.
- Worker tests stub Prisma delegates with `Object.defineProperty` and restore
  them at the end. Follow that pattern instead of touching a database.
- `apps/worker/src/clients/tests/binance-recovery.test.ts` runs a local `ws`
  server, not Binance.

Remaining offline manual scripts:
`apps/worker/src/backtesting/tests/test-backtest-engine.ts` and
`apps/worker/src/utils/tests/test-retry.ts` (`pnpm exec tsx <path>`).

## 3. Manual scripts that need PostgreSQL with real candles

Run only with a real `packages/database/.env` and synced data, using
`pnpm exec tsx --env-file=packages/database/.env <path>`.

- `apps/worker/src/backtesting/tests/`: `test-backtest-runner`,
  `test-ema-trend-pullback.strategy` (needs 4,320 contiguous SOLUSDT H1
  candles), `test-historical-loader`, `test-range-backtest` (`--start` /
  `--end`, hour-aligned UTC, max 180 days)
- `apps/worker/src/services/tests/`: `market-feature-tests`, `test-atr`,
  `test-bollinger-service`, `test-database-quality`, `test-macd`,
  `test-moving-averages`, `test-volatility`
- `packages/database/src/test-candle-repository.ts`
- `apps/worker/src/research/tests/test-lina-ledger-db.ts`: Lina's ledger on a
  **throwaway** database with the `add_lina_ledger` migration; ledger rows are
  never deleted, so it refuses to run unless `LINA_LEDGER_TEST=throwaway`
- `pnpm research:lina-exposure <H1|H2|H3>`: reads (never writes) the exposure
  sources and writes a holdout's evidence file into `apps/worker/research-results`

These read, and some write, the configured database. Never point them at a
production database without asking.

## 4. Manual scripts that call Binance

`apps/worker/src/clients/tests/test-binance.ts`, `test-collector.ts`, and
`apps/worker/src/services/tests/test-websocket.ts` hit live Binance endpoints.
They can fail from network problems, region blocks, or rate limits. Report such
failures as environmental, not as code bugs. Data-service scripts such as
`test-data-repair`, `test-funding-sync`, `test-historical-service`, `test-trailing-gaps` and
`test-data-quality` may also reach Binance or the DB, so read the file first.

## 5. CI

`.github/workflows/ci.yml` runs install → generate → build → typecheck → test
→ lint on every push and pull request. Keep it green, and don't skip a failing
step.

## Reporting

Say which group you ran (automated / DB / network), paste the failing
assertion, and name anything you skipped and why. Do not describe a DB or
network script as passing if it was skipped.
