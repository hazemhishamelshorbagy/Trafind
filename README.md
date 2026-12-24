<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/brand/trafind-logo-dark.svg">
  <img src="apps/web/public/brand/trafind-logo.svg" alt="Trafind" width="243">
</picture>

# Trafind

Trafind is a crypto trading research platform for Binance Spot and USDⓈ-M Futures, written in
TypeScript. It collects and repairs market data and tests trading ideas under rules fixed before
the results. It trades simulated accounts with fees, slippage and funding included. An office of
eleven robot employees reports only facts stored in the database.

**It never places real orders.** It aims to become a Spot and Futures trading bot, but each step
toward real money is gated by evidence from periods nobody has seen. No strategy has passed that
gate yet.

![The Trafind office, dark theme](docs/images/office-dark.png)

## Where the project stands (December 2026)

| Area | State |
| --- | --- |
| Market data | Spot and Futures candles (1m to 1d), funding, mark price, premium index and open interest, about two years per coin, repaired automatically |
| Shared trading engine | One code path for fills, sizing, stops and risk exits. Backtests replay the same engine that paper accounts use |
| Strategy research | 12 studies, 2 market measurements and a generated discovery batch, each with rules committed before its run. None passed: each was rejected, unclear or closed |
| Forward test 1 | Two ideas trade a live paper portfolio from 2026-12-14 to 2027-06-14, with no rule changes until it ends |
| Paper accounts | Five 4h Futures accounts on an EMA cross, to be judged between February and March 2027 |
| Behaviour discovery (Lina) | 66 generated ideas screened in campaign `c-futures-1`. The 44 leads are candidates, not evidence. Round 1 waits for days kept unseen (H3, 2027-07-05 to 2027-12-14) |
| Real-money trading | Not built. It comes only after an edge holds out of sample and on paper |

## The full cycle

Each box is code in this repository. Data flows down. An idea moves one step toward real
money only after it passes the step before, and every trial is counted, including the ones
that fail.

```mermaid
flowchart TD
    subgraph DATA["1. Data (Dex)"]
        B["Binance REST and WebSocket<br/>Spot and USDⓈ-M Futures"] --> C["Collectors, mappers, validators"]
        C --> DB[("PostgreSQL<br/>candles, funding, open interest")]
        DB --> R["Gap detection and repair"]
        R --> DB
        N["News sites with open terms<br/>(Nora)"] --> DB
    end

    subgraph FEATURES["2. Features"]
        DB --> F["Indicators: SMA, EMA, RSI, ATR, MACD, volatility"]
        DB --> M["Market report (Mira)<br/>for people, never traded"]
    end

    subgraph RESEARCH["3. Research, rules before results"]
        F --> S["Study spec committed<br/>settings, periods, pass rules"]
        S --> BT["Backtest = replay of the paper engine<br/>fees, slippage, funding always on"]
        BT --> J{"Passes on a hidden period?"}
        J -- "no" --> X["Rejected or unclear<br/>kept and counted"]
        F --> L["Lina: generated hypotheses<br/>screened in batches, insert-only journal"]
        L --> LD["Leads: candidates, not evidence"]
        LD --> RD["Confirmation round<br/>committed before its unseen days"]
        RD --> J
    end

    subgraph PAPER["4. Paper trading"]
        J -- "yes" --> P["Paper accounts and forward tests<br/>Theo (Spot), Felix (Futures)<br/>same engine, live 1h candles"]
        P --> RK["Risk limits (Rhea)<br/>daily loss, drawdown lock"]
        P --> PN["Equity, profit, fees (Penny)"]
        P --> FV{"Months of paper results hold?"}
        FV -- "no" --> X
    end

    subgraph LIVE["5. Real money: not built"]
        FV -- "yes" --> EX["Trade-only, IP-restricted keys<br/>idempotent orders, reconciliation, kill switch"]
        EX --> SM["Small amount, only if the user decides"]
    end

    subgraph OFFICE["Office and operations"]
        O["Next.js office: eleven robots<br/>password login, server-side proxy"]
        AL["Alerts, daily report, Telegram check-ins<br/>daily backup (Otto)"]
    end

    DB -.-> O
    P -.-> O
    RK -.-> AL
```

### How the code is split

```mermaid
flowchart LR
    W["apps/worker<br/>Binance clients, repair, schedulers,<br/>paper trading, research runners"] --> TC["packages/trading-core<br/>pure logic: indicators, strategies,<br/>engine, backtests, research statistics"]
    W --> D["packages/database<br/>Prisma 7 schema, migrations,<br/>repositories"]
    A["apps/api<br/>Express 5 + Zod, bearer auth,<br/>CORS, rate limit"] --> TC
    A --> D
    WEB["apps/web<br/>Next.js 16 office (BFF)"] --> A
    D --> PG[("PostgreSQL")]
```

`trading-core` has no database, network or environment access. Backtests, paper trading and any
future live trading call the same functions.

### Full code map

![Trafind code map](docs/images/floorplan-trafind.png)

An interactive map of the whole codebase, made with [Floorplan](https://github.com/haydenschmitty/floorplan): 429 code files, 32 server addresses, and the outside services (PostgreSQL, Binance, the Binance data archive, Telegram, GDELT news). Generated Prisma code is left out. Every part, file and address has a plain-language name and one-line description, with three walk-through flows (a Binance price to a simulated trade, opening a room in the office, running a study) and a short tour.

To explore it, download [`docs/floorplan/trafind-map.html`](docs/floorplan/trafind-map.html) and open it in any browser. It is one file and needs no internet.

## The office

Each employee has a room. The office and the rooms repeat stored facts only. No room can start
research or place an order.

| | |
| --- | --- |
| ![Sign in](docs/images/login.png) | ![The office, light theme](docs/images/office-light.png) |

| Employee | Job | Room |
| --- | --- | --- |
| **Dex**, data keeper | Collects every candle and looks for holes in the history | ![Dex's room](docs/images/room-data.png) |
| **Nora**, news reader | Collects headlines and shows who else reports them. She never calls news true or fake | ![Nora's room](docs/images/room-news.png) |
| **Mira**, market analyst | Describes what each coin is doing, next to Nora's headlines | ![Mira's room](docs/images/room-markets.png) |
| **Quinn**, strategy tester | Replays strategies on past prices with fees, and keeps every idea he screens | ![Quinn's room](docs/images/room-research.png) |
| **Theo**, Spot trader | Trades simulated Spot accounts | ![Theo's room](docs/images/room-trading.png) |
| **Felix**, Futures trader | Trades simulated Futures accounts and forward test 1, long and short, without leverage | ![Felix's room](docs/images/room-futures.png) |
| **Cara**, arbitrage watcher | Watches funding and the gap between Spot and Futures prices. She never trades | ![Cara's room](docs/images/room-arbitrage.png) |
| **Lina**, behaviour researcher | Screens generated hypotheses under fixed rules and confirms them only on days nobody has seen | ![Lina's room](docs/images/room-behaviour.png) |
| **Rhea**, risk officer | Stops accounts that lose too much, and watches Lina's research budget | ![Rhea's room](docs/images/room-risk.png) |
| **Penny**, accountant | Counts equity, profit, loss and fees | ![Penny's room](docs/images/room-finance.png) |
| **Otto**, systems engineer | Keeps the services, backups and alerts running | ![Otto's room](docs/images/room-systems.png) |

## Rules the code keeps

- **No lookahead.** A signal on candle `i` uses candles `0..i` only and fills at candle `i+1`'s open.
- **Costs always on.** Every fill pays fee and slippage. Futures positions pay every real funding
  event while open, at each symbol's own schedule.
- **Stops that gap fill at the open**, not at the stop price.
- **One code path.** `processPaperCandle` is the only implementation of fills, sizing, stops and
  risk exits. A parity test guards the backtest against drifting from it.
- **Rules before results.** A study's settings, periods and pass rules are committed before its first
  run, and a hidden period is used once. Every candidate is registered and counted.
- **Data readiness gates trading.** Paper trading waits while the history has gaps.
- **News and research notes never trade** until a backtest that respects publication time has tested them.

Details are in [`docs/audit-correctness.md`](docs/audit-correctness.md),
[`docs/strategy-research.md`](docs/strategy-research.md),
[`docs/research-framework.md`](docs/research-framework.md) and
[`docs/lina-behaviour-discovery.md`](docs/lina-behaviour-discovery.md).

## Workspace

| Path | Role |
| --- | --- |
| `packages/trading-core` | Pure trading logic: indicators, strategies, the paper engine, backtest replay, risk metrics, research statistics |
| `packages/database` | Prisma 7 schema, migrations, the committed generated client and repositories |
| `apps/worker` | Binance clients, gap repair, schedulers, paper trading, news, daily report, backups, research runners |
| `apps/api` | Express 5 + Zod API with bearer auth, CORS allowlist and rate limit |
| `apps/web` | Next.js 16 office with password login and a server-side proxy to the API |
| `apps/worker/research-*` | Committed research results, campaigns, rounds and the insert-only journal |
| `docs/` | Audit, research rules and results, the [indicator guide](docs/indicators.md), brand |

## Getting started

Requirements: Node.js 20 or newer, pnpm 12 and PostgreSQL 15 or newer.

```sh
pnpm install
cp packages/database/.env.example packages/database/.env   # set DATABASE_URL
pnpm --filter @trafind/database generate
pnpm --filter @trafind/database migrate:dev                 # a development database only
pnpm build
pnpm dev                                                   # worker, API and office together
```

On Windows PowerShell, copy the file with
`Copy-Item packages/database/.env.example packages/database/.env`.

Environment files:

| File | Holds |
| --- | --- |
| `packages/database/.env` | `DATABASE_URL` |
| `apps/api/.env` | `PORT`, `HOST`, `API_AUTH_TOKEN`, `CORS_ORIGIN`, `TRADING_SYMBOLS`, rate limits |
| `apps/worker/.env` | `TRADING_SYMBOLS`, logging, alerts (`pnpm telegram` sets up Telegram), `DAILY_REPORT_HOUR`, `CHECK_IN_HOURS`, `BACKUP_DIR` |
| `apps/web/.env.local` | `TRAFIND_API_BASE_URL`, `API_AUTH_TOKEN`, `DASHBOARD_PASSWORD`, `DASHBOARD_SESSION_SECRET`, `DASHBOARD_ORIGIN` |

Never commit these files.

## Commands

```sh
pnpm build                 # database, trading-core, worker, api, web (Turbo orders it)
pnpm typecheck             # sources and tests
pnpm test                  # every offline Vitest suite (no database, no network)
pnpm lint

pnpm study <id>            # run a registered study
pnpm discover plan         # write a batch of generated hypotheses
pnpm research:audit        # check the research records against the database
pnpm research:lina-loop    # Lina's discovery loop, within the budget the user set
pnpm forward-test:replay   # forward test 1 progress (never decides early)
```

CI (`.github/workflows/ci.yml`) runs build, typecheck, lint and tests on every push and pull
request. Scripts named `test-*.ts` need a real database or Binance access, so they run by hand:
`pnpm exec tsx --env-file=packages/database/.env <path>`.

## How this was built

How this was built: I own the design, the trading rules and the review of every commit. AI coding agents wrote much of the code under that review, as the co-author tags in the history show.

## Licence

© 2026 Hazem Hisham. All rights reserved. See [LICENSE](LICENSE).
