# Trafind

Crypto trading research platform (Binance; symbols set by `TRADING_SYMBOLS`, default SOL, BTC, ETH, BNB, XRP against USDT). It
collects and repairs candles, computes indicators, backtests strategies, and
runs simulated paper-trading accounts for Spot and USDⓈ-M Futures. There is no
live order execution. The goal is to grow it into a multi-symbol, Spot +
Futures trading bot, gated by out-of-sample evidence before real money.

## Workspace (pnpm + Turborepo, ESM, TypeScript strict)

| Path | Role |
| --- | --- |
| `packages/trading-core` | **Pure trading logic**: indicators, strategies, the trading engine (`paper/paper-trading.engine.ts`), the backtest replay of it, and risk metrics. No database, network, or env access |
| `packages/database` | Prisma 7 schema, migrations, generated client (`src/generated/prisma`, committed), repositories |
| `apps/worker` | Binance REST/WebSocket clients, gap repair, indicator services, historical loader, paper-trading service (persistence + scheduling) |
| `apps/api` | Express 5 + Zod API, bearer auth, CORS allowlist, in-memory rate limit |
| `apps/web` | Next.js 16 office: robot employees (`src/lib/team.ts`), each with a room, password login, server-side proxy (BFF) to the API. Reports may only state stored facts |

`trading-core` and `database` are consumed through their compiled `dist/`, so
run `pnpm build` (Turbo orders it) before running or typechecking the apps.
Anything that decides a trade belongs in `trading-core`. Keep I/O out of it so
backtest, paper, and live trading call the same functions.

Use pnpm only (root `pnpm-lock.yaml`). Do not add `package-lock.json` or nested
lockfiles/workspace files.

Next.js here is newer than most training data: read `apps/web/AGENTS.md` and
the docs in `node_modules/next/dist/docs/` before changing `apps/web`.

## Trading-logic rules (do not break)

- **No lookahead.** A signal computed on candle `i` may use only candles
  `0..i` and executes at candle `i+1`'s open.
- **Costs always on.** Every simulated fill applies fee and slippage; Futures
  positions pay every funding event that happened while they were open.
- **Shorts are Futures only.** `assetQuantity` is negative while short. Only a signal
  with a `stopLoss` opens a position, and one signal never closes and reverses. The exception
  is a signal's `target` (a share of equity, changed in steps): Spot backtests only, because
  it has no stop and its pending order is not stored.
- **Stops that gap fill at the open**, not at the stop price.
- **One code path.** `processPaperCandle` is the only implementation of fills,
  sizing, stops, and risk exits. `runBacktestEngine` replays it over history,
  and future live trading must call it too. Never add fill or risk logic to
  the backtest; `backtest-paper-parity.test.ts` guards this.
- **Data readiness gates trading.** Paper trading stays disabled while the
  initial 1m or 1h history has gaps. `apps/worker/src/config/candle-collection.ts`
  lists every collected timeframe; those only used by backtests never gate it.
- **Order rules restrict entries only.** Pass `SymbolRules` to the engine for
  rounding and minimums; never let them block a stop or risk exit.
- **Never assume an 8h funding schedule.** Intervals differ by symbol and change
  over time; pass the engine the rate of each real event. It refuses Futures
  candles longer than 1h, which could hide events; longer backtests pass 1h
  `executionCandles`.
- **Never trust archive times.** Binance's open interest files were labelled five
  minutes early for months. Load them only through `restoreMeasurementTimes`, and
  accept gaps in open interest.
- **News and the market report never trade.** `describeMarket` and stored headlines
  are for people. Before a strategy uses them, backtest them, with a headline's
  `availableAt` and never its `publishedAt`. Add a news site only if its terms
  allow automated reading.
- **Research notes never trade.** Sources, lessons, and ideas live in
  `apps/worker/src/research`; `pnpm research` copies them into `research_notes`. Record
  what was really read (`reading`) and the limits of every claim.
- **Same history window everywhere.** Smoothed indicators depend on where their
  history starts. Give a strategy `lookbackCandles` and select its candles with
  `selectStrategyHistory`, never with a custom slice.
- **Rules before results.** Fix a study's settings, periods, and pass rules in
  `docs/strategy-research.md` and commit them before its first run. A hidden period
  is run once.
- **Count and keep everything.** From study 12, register each candidate in
  `apps/worker/src/research/candidates.ts` in the rules commit, save results with
  `saveStudyResults`, and judge the signal-only run (`signalOnly`) beside the account run.
- **One research pipeline.** New studies are a `StudySpec` plus a definition in
  `apps/worker/src/research/studies`, run by `pnpm study <id>`, with their data in
  `research/data-ledger.ts`. Commit `apps/worker/research-results`; see `docs/research-framework.md`.
- **Generated ideas are data.** Discovery hypotheses are `StrategySpec`s in a committed batch file
  (`pnpm discover plan`), registered and counted from that commit, run by `pnpm study d-<batch>`, and
  never edited after. Never run generated code; a lead needs a confirmatory study before a forward test.
- **Lina's rules are fixed.** Behaviour discovery uses `LINA_RULES` (now `LINA_RULES_V2`) unchanged;
  a new version is a new frozen object, approved by the user and recalibrated (`pnpm research:lina-calibration`); a campaign must
  pass `validateCampaign`. Discovery is registered by the insert-only journal; each confirmation
  round's rules are committed before its slice begins. Holdout days count as exposed only from
  stored records (`mira_snapshots`, `sent_messages`, `api_read_log`), which are insert-only. See
  `docs/lina-behaviour-discovery.md`.
- **Paper accounts always trade on 1h candles.** A longer `interval` only sets when the
  strategy decides. Use `selectStrategyStep` for this in backtests, paper, and live.
- Timeframe names and lengths live only in `trading-core`
  (`config/candle-intervals.ts`).
- Paper Futures accounts are 1x isolated margin; changing leverage requires
  liquidation-math tests.
- `docs/audit-correctness.md` records the current verified behavior; update it
  when fill, risk, or sizing semantics change.

## Commands

See the `run-tests` and `db-migration` skills in `.claude/skills/` for details.

```sh
pnpm install
pnpm --filter @trafind/database generate
pnpm build          # turbo: database, trading-core, worker, api, web
pnpm typecheck      # sources and tests
pnpm test           # all Vitest projects (offline)
pnpm lint
pnpm dev            # worker, API, and web together (not turbo dev: it hangs on Ctrl+C on Windows)
pnpm --filter @trafind/api dev
pnpm --filter @trafind/worker dev
pnpm --filter @trafind/web dev
```

## Environment

- `packages/database/.env`: `DATABASE_URL` (PostgreSQL 15+). The database
  client loads this file itself and **throws at import** if `DATABASE_URL` is
  unset, so anything importing `@trafind/database` needs it defined.
- `apps/api/.env`: `PORT`, `HOST` (default `127.0.0.1`), `API_AUTH_TOKEN` (required in
  production or when `HOST` is not local; same value in `apps/web/.env.local`),
  `CORS_ORIGIN`, `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_MS`.
- `apps/worker/.env` and `apps/api/.env`: `TRADING_SYMBOLS`, a comma-separated
  list (default in `DEFAULT_TRADING_SYMBOLS`, max 10, legacy `SYMBOL` still read). Keep both apps
  on the same list. Parsing lives in `trading-core` (`config/trading-symbols.ts`).
  Initial-history readiness is tracked per symbol.
- `apps/worker/.env` observability: `LOG_FORMAT` (`json`|`pretty`), `LOG_LEVEL`,
  and optional alerts via `ALERT_TELEGRAM_BOT_TOKEN` + `ALERT_TELEGRAM_CHAT_ID`
  (set by `pnpm telegram`)
  or `ALERT_WEBHOOK_URL` + `ALERT_WEBHOOK_KIND` (`discord`|`slack`|`generic`).
  `DAILY_REPORT_HOUR` (default 9, local time) sets the daily report and `CHECK_IN_HOURS`
  (default 4, 0 = off) Theo's check-in after each UTC block; `BACKUP_DIR` turns on
  the daily `pg_dump` backup and `PG_DUMP_PATH` locates it (`apps/worker/src/daily`).
  Use `log` and `alerter` from `apps/worker/src/observability` instead of
  `console` in new worker code; alerts never throw and are de-duplicated.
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
