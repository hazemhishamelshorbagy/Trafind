# Trafind Correctness Audit — Read-Only

This audit examines backtest, execution, risk, sizing, indicator, and paper-trading code for lookahead, fill-price behavior, stop/target semantics, gap handling, fees/slippage/funding, liquidation math, position sizing, walk-forward logic, secrets, and test coverage. No files were modified.

> **Superseded for the backtest engine (engines unified).** The backtest no longer has its own fill, sizing, or risk logic. `runBacktestEngine` (`packages/trading-core/src/backtesting/backtest-engine.ts`) replays `processPaperCandle` (`packages/trading-core/src/paper/paper-trading.engine.ts`) candle by candle on a Spot or USDⓈ-M Futures account, using `BacktestConfig` as the `PaperRiskConfig`. The paper-engine answers below therefore now apply to backtests too:
> - Daily-loss and max-drawdown limits **force-close** the position (at the open or intrabar at the threshold price) instead of only blocking new entries, and max drawdown locks the run.
> - Peak equity is updated intrabar from the candle high while in a position.
> - A position that breaches a limit right after entry costs is closed at once.
> - Exit reasons now include `DAILY_LOSS_LIMIT`, `MAX_DRAWDOWN_LIMIT`, and `LIQUIDATION`. A closed trade's `exitTime` is the open time of the exit candle, or the last close time for `END_OF_BACKTEST`.
> - The backtest-only `risk-manager.ts`, `portfolio-simulator.ts`, and `trade-recorder.ts` were removed. Section 7's "Backtest" sizing path is now the paper formula.
> - Funding is charged on a candle whose open is exactly a funding event. The paper service reads the real events from Binance for the candles it processes, so contracts that pay every 4h or 1h, and schedule changes, are charged correctly. A rate stays mandatory at 00:00, 08:00, and 16:00 UTC (`isFundingTime`); a missing one there throws. Previously only those three times were charged.
> - The engine refuses Futures candles longer than one hour, because events inside them would be missed. Futures backtests on 4h and 1d candles decide on those candles and execute on 1h candles (`futures.executionCandles`), so every funding event is charged.
> - Futures paper accounts can decide on 4h candles (`interval` H4). Like the backtest, they execute, check stops and risk limits, and pay funding every hour; the strategy is asked only when its 4h candle closes (`selectStrategyStep`, shared with the backtest). The 4h candles are built from stored 1h ones (`aggregateCandles`), so a decision never waits for a separate download, and an unfinished or incomplete candle is never used. Checked on 2026-12-10 by running the worker's service from 2025-12-01 to 2026-06-10 on five coins: all 2,538 stored entries, exits, and funding payments equalled the backtest's. Spot accounts stay on 1h, because Spot backtests fill on the strategy's own candles.
> - Funding history is stored in `funding_rates` (800 days per symbol, synced by `apps/worker/src/services/funding-rate.service.ts`) and charged in Futures backtests. The API refuses a Futures backtest (422) if a candle is missing, or a rate is missing at 00:00, 08:00, or 16:00 UTC. A missing event at any other hour can't be detected, because schedules differ. Binance stamps many events a few milliseconds late, so times are rounded to the minute. The paper-trading rate lookup previously required the exact millisecond and failed for those events.
> - **Short positions (Futures only, 1x).** `assetQuantity` is negative while short; trade quantities stay positive. With no position, BUY opens a long and SELL opens a short, and only if the signal has a `stopLoss`. With a position, the opposite signal only closes it; one signal never closes and reverses. Spot accounts never open a short. Strategies receive the current side as the second argument of `analyze()`.
> - Shorts mirror longs: the stop is rounded up to a tick, a gap above it fills at the open, slippage makes every fill worse, and peak equity uses the candle low. Funding is `-quantity * open * rate`, so a short receives a positive rate. Estimated liquidation is `(entry + margin / quantity) / 1.005`; a short that opens beyond it closes at the liquidation price, because isolated margin caps the loss.
> - When one candle reaches several exit prices (drawdown, daily loss, liquidation, stop), the one nearest to the open is used. On 400 random long-only markets, the engine gave the same results before and after shorts were added.
> - Futures backtests and new Futures paper accounts pay Binance's regular taker fee, 0.05% (`TAKER_FEE_RATES`); Spot pays 0.1%. Both use 0.05% slippage. Futures runs and accounts created before 2026-12-10 keep the 0.1% they started with. Futures backtests use candle prices instead of the mark price for funding and liquidation. Their buy-and-hold comparison uses Futures prices without funding.
> - Hourly mark price, premium index, and open interest are stored for 800 days (`futures-data.service.ts`), for research only. Open interest older than 29 days comes from Binance's archive, which printed times five minutes before the real measurement from 19-20 April to 15 November 2026, depending on the symbol. Each archive day is compared with the mark price, stored at its real time, and refused if neither time fits. A few hours are missing at Binance itself, so anything that reads open interest must accept gaps.
> - `runBacktestEngine` returns `riskLockedAt`, the candle on which the drawdown limit ended trading. The rest of such a test is cash, so its comparison with buy-and-hold says little about the strategy.
> - Headlines are stored in `news_items` from the Federal Reserve, SEC, CFTC, and GDELT's article list (title and link only). `availableAt` is when a headline could first be read here; `publishedAt` is what the site claims and can be wrong. The market report (`trading-core/src/market/market-report.ts`) describes each coin with untested limits. `apps/api/src/services/news-trust.ts` labels each headline by the evidence in stored titles; the labels are computed on request, change as more headlines arrive, and prove nothing true or fake. None of these influences a trade.
> - **Target positions (Spot backtests only).** A signal can ask for a `target`: a share of equity from 0 to 1. At the next open the engine buys or sells only the difference, with fee and slippage on each fill, and only if the position at the signal's close is further from the target than its `tolerance`. Order rules can skip a change of size, never a full exit. Risk limits still close the position and block buying. Fills from flat to flat form one trade with average prices. There is no stop, and the pending target is not stored in the database, so paper accounts must not use it. `trend-ensemble.test.ts` covers this.
> - **Grid accounts (Futures backtests only, added 2026-12-11 for study 9).** A signal with `grid` starts a grid at the next open if none runs. The steps above the reference (long) or below it (short) are bought or sold at the open with the taker fee; each other step rests an order at its level. A resting order fills at its own price, with the maker fee and slippage, only when the price passes beyond it (a touch does not fill), and an order rested by a fill can fill only from the next candle. Inside a candle the price is assumed to move against the grid first: orders on that side fill from the nearest, and the stop or liquidation, checked between fills with the position as it stands, ends the grid before anything on the other side fills. A stop the open has passed fills at the open. A close beyond the winning edge ends the grid at the next open. A partial close frees its share of the isolated margin. Grid accounts may use 1x to 3x leverage, with the usual liquidation formula; every other Futures account stays 1x. The grid is not stored in the database, so paper accounts cannot run one yet. `grid.test.ts` covers this.
> - Strategies can set `lookbackCandles`, the fixed number of latest candles `analyze()` receives (1,000 for EMA Trend Pullback). Previously a backtest used all history since its start while a paper account loaded about 200 candles, so EMA and RSI values differed: over 425 days of hourly candles ending 2026-12-09, 749 of 9,200 BTCUSDT signals and 880 of 9,200 SOLUSDT signals disagreed. Both now use the same window.
> - Backtests accept `warmupCandles`, leading candles used only as indicator history. The API loads up to one lookback of unbroken candles before the requested range and records the count in the run's configuration. A run with fewer than a full lookback can still differ slightly from paper trading at its start.
> - Entries follow Binance's market-order rules when they are stored (`symbol_rules`, refreshed daily by the worker; `packages/trading-core/src/paper/symbol-rules.ts`). The stop is rounded down to a tick, the position is sized for that stop, and the quantity is capped at the maximum and rounded down to a step. Entries below the minimum quantity or value are skipped and reported (`rejectedEntry`, `rejectedEntries`). Spot entries must still meet the minimum value at the stop price. Exits are never restricted, and simulated fill prices are not rounded to ticks because they represent an average fill.
> - **Skipped orders.** When an entry or exit came due but was not placed, `processPaperCandle` returns `skippedOrder` with a code (`SkipCode`): risk lock, no stop, the open past the stop, drawdown or daily-loss limit, an order-rule rejection, no size, or strategy orders turned off. It is computed beside the existing gates and never changes a fill; `skipped-orders.test.ts` covers each code, and the parity test still passes. A repeated same-side signal while a position is open is not a skip. The worker stores it in `paper_skipped_orders` with the candle, naming turned-off orders `PAUSED` or `NO_STRATEGY`. People read it in Rhea's room; nothing trades on it.
> - **Pause everything.** `POST /api/paper-trading/pause-all` pauses every running account outside a portfolio and every portfolio in one transaction. Paused accounts with a position keep running their stops and risk exits; only strategy orders stop. Each portfolio is resumed with `PATCH /api/paper-trading/portfolios/:id`, each account with its own switch.
> - Backtests apply today's rules to the whole range, because Binance publishes no history. Without stored rules, entries are not rounded; the API records the rules used, or `null`, in the run's configuration.
> - `tests/backtest-paper-parity.test.ts` asserts that backtest fills equal a batched paper-account replay on seeded markets.
>
> **Paths moved since this audit.** Indicators, strategies, the backtest engine, the risk manager, the paper-trading engine, and the paper risk metrics now live in `packages/trading-core/src/` (`indicators/`, `strategies/`, `backtesting/`, `paper/paper-trading.engine.ts`, `paper/risk-metrics.ts`), and their offline tests are now Vitest `*.test.ts` files in `packages/trading-core/tests/` (worker offline scripts became `*.test.ts` beside their old locations; print-only scripts were replaced with asserted tests). File contents and line numbers are unchanged except `performance-analyzer.ts`, where `profitFactor` is now `null` instead of `Infinity` when there are no losing trades.

## 1. Lookahead — NO

No indicator or signal uses future data or the current candle's close before it is closed in a way that affects execution on the same candle.

- **Backtest engine** generates the signal at the end of candle `i` using `candles.slice(0, i + 1)` (apps/worker/src/backtesting/backtest-engine.ts:226), but the signal is only executed at the **next** candle's open (apps/worker/src/backtesting/backtest-engine.ts:104-191). The current candle's close is known at its close, so using it to generate a signal for next-candle execution is not lookahead.
- **Paper trading engine** calls `strategy.analyze(history)` where `history = candles.slice(0, candleIndex + 1)` (apps/worker/src/paper-trading/paper-trading.service.ts:385, apps/worker/src/paper-trading/paper-trading.engine.ts:451), but the resulting signal only sets `pendingAction` (apps/worker/src/paper-trading/paper-trading.engine.ts:457-461), acted on in the **next** candle iteration (apps/worker/src/paper-trading/paper-trading.engine.ts:313-383). `pendingAction` is reset to `null` at the start of each candle (apps/worker/src/paper-trading/paper-trading.engine.ts:385-388).
- **Indicators** (RSI, MACD, ATR, EMA, SMA, returns, volatility, market features) consume only historical closes/OHLC up to the current index. Examples: apps/worker/src/quantative/rsi.ts:112-159; apps/worker/src/quantative/atr.ts:109-132; apps/worker/src/quantative/moving-averages.ts:5-77.
- The strategy `ema-trend-pullback.strategy.ts:50` computes `stopLoss` from `candles[candles.length - 1].close` (latest closed candle's close), valid for a signal executed on the next candle.

## 2. Fill Price — Next Candle Open vs Same Candle Close

Entries and exits are filled at the NEXT candle's open (not the same candle's close) in both backtesting and paper trading.

Backtest engine (apps/worker/src/backtesting/backtest-engine.ts):
- Entry: line 106 — `const expectedEntryPrice = candle.open;`
- Strategy exit: line 186 — `closePosition(candle.open, candle.openTime, "STRATEGY_EXIT");`
- Stop-loss exit: lines 202-205 — `candle.open < activeStopLoss ? candle.open : activeStopLoss`
- Final close: line 233 — `candles[candles.length - 1].close` (end-of-backtest only)

Paper trading engine (apps/worker/src/paper-trading/paper-trading.engine.ts):
- Entry: line 330 — `const executionPrice = candle.open * (1 + next.slippageRate);`
- Exit: line 248 — `const executionPrice = expectedPrice * (1 - next.slippageRate);` where `expectedPrice` is `candle.open` (lines 314, 320, 394, 445, 447)
- Stop-loss exit: line 425 — `candle.open < next.stopLossPrice ? candle.open : next.stopLossPrice`

The signal is generated on candle `i` (using its close) and executed on candle `i+1` at candle `i+1`'s open. No entry/exit is filled at the same candle's close.

## 3. Stop vs Target — Which Is Assumed First?

There is no take-profit / target concept implemented. The only exit reasons are `STOP_LOSS`, `STRATEGY_EXIT`, and `END_OF_BACKTEST` (apps/worker/src/backtesting/performance.types.ts:1-4). Therefore the question of stop-vs-target priority does not arise in code.

Exit evaluation order within a candle (backtest engine):
1. Strategy exit (`STRATEGY_EXIT`) — apps/worker/src/backtesting/backtest-engine.ts:184-190
2. Stop loss (`STOP_LOSS`) — apps/worker/src/backtesting/backtest-engine.ts:196-212

Paper trading engine exit order within a candle (apps/worker/src/paper-trading/paper-trading.engine.ts):
1. Opening risk check / drawdown/daily-loss lock exit — line 313-314
2. Pending SELL strategy exit — line 320
3. Liquidation check — lines 410-418
4. Stop-loss check — lines 419-429
5. Intrabar risk exit — lines 440-448

No target/take-profit price exists in either engine.

## 4. Gap Past Stop — Fill at Stop Price or Gap Price?

Fill at the gap price (candle open), not the stop price, when the candle opens past the stop.

Backtest engine (apps/worker/src/backtesting/backtest-engine.ts:202-205):
```ts
const stopExecutionPrice =
  candle.open < activeStopLoss
    ? candle.open
    : activeStopLoss;
```

Paper trading engine (apps/worker/src/paper-trading/paper-trading.engine.ts:423-428):
```ts
referencePrice:
  candle.open < next.stopLossPrice
    ? candle.open
    : next.stopLossPrice,
```

Same behavior: gap price (`candle.open`) when gapped past the stop. Intrabar risk exits in paper trading use `candle.low <= referencePrice` (apps/worker/src/paper-trading/paper-trading.engine.ts:157) and fill at `intrabarRiskExit.referencePrice` (line 445).

## 5. Taker/Maker Fees, Slippage, Funding — Applied Where, With What Values

Yes, all three are applied. Fee and slippage are applied on every entry and exit; funding is applied every 8 hours on open USDⓈ-M Futures positions.

Backtest configuration (apps/worker/src/backtesting/backtest.config.ts:13-23):
- `feeRate: 0.001` (0.1%)
- `slippageRate: 0.0005` (0.05%)

Fee + slippage application — backtest (apps/worker/src/backtesting/execution-simulator.ts:38-46):
```ts
const executionPrice =
  action === "BUY"
    ? expectedPrice * (1 + slippageRate)
    : expectedPrice * (1 - slippageRate);
const slippage = Math.abs(executionPrice - expectedPrice);
const totalValue = executionPrice * quantity;
const fee = totalValue * feeRate;
```
Applied on buy (apps/worker/src/backtesting/backtest-engine.ts:156-162) and sell (apps/worker/src/backtesting/backtest-engine.ts:74-80). Buy-and-hold benchmark also applies both (apps/worker/src/backtesting/buy-and-hold-benchmark.ts:33-55).

Paper trading — fee and slippage (apps/worker/src/paper-trading/paper-trading.engine.ts):
- Slippage on entry: line 330 — `candle.open * (1 + next.slippageRate)`
- Slippage on exit: line 248 — `expectedPrice * (1 - next.slippageRate)`
- Fee on entry: line 358 — `const fee = notional * next.feeRate;`
- Fee on exit: line 250 — `const fee = executionPrice * quantity * next.feeRate;`
- `feeRate` and `slippageRate` are per-account fields (apps/worker/src/paper-trading/paper-trading.engine.ts:41-42), defaulting from Prisma `feeRate` (0.001) and `slippageRate` (0.0005) in the schema (packages/database/prisma/schema.prisma:120-121)

Funding — paper trading only (apps/worker/src/paper-trading/paper-trading.engine.ts:284-306):
```ts
if (
  next.marketType === "USD_M_FUTURES" &&
  next.assetQuantity > 0 &&
  candle.openTime.getUTCHours() % 8 === 0
) {
  const fundingAmount = -next.assetQuantity * candle.open * fundingRate;
  ...
}
```
Applied at UTC hours 0, 8, 16 when a position is open. `fundingRate` is fetched from `getBinanceFundingRateAt` (apps/worker/src/paper-trading/paper-trading.service.ts:378-381). Throws if undefined (line 290). **No funding in the backtest engine** — backtest config has no funding parameter.

Taker/maker distinction: **Not implemented.** A single `feeRate` is used for both taker and maker; there is no separate maker fee or post-only logic.

## 6. Liquidation Price Formula (Isolated Margin, Maintenance Margin)

Applies only to USDⓈ-M Futures (1x leverage enforced), isolated margin. Spot returns `null` (no liquidation).

Source: apps/worker/src/paper-trading/paper-trading.engine.ts:175-186
```ts
function liquidationPrice(account: PaperAccountState) {
  if (
    account.marketType !== "USD_M_FUTURES" ||
    account.averageEntryPrice === null
  ) {
    return null;
  }

  return account.averageEntryPrice *
    (1 - 1 / account.leverage + MINIMUM_MAINTENANCE_MARGIN_RATE) /
    (1 - MINIMUM_MAINTENANCE_MARGIN_RATE);
}
```
Constant: `MINIMUM_MAINTENANCE_MARGIN_RATE = 0.005` (apps/worker/src/paper-trading/paper-trading.engine.ts:13).

With `leverage = 1` (enforced at line 198-202) and `maintenance = 0.005`:
```
liqPrice = entryPrice * (1 - 1 + 0.005) / (1 - 0.005)
         = entryPrice * 0.005 / 0.995
         ≈ entryPrice * 0.005025
```

Liquidation check: apps/worker/src/paper-trading/paper-trading.engine.ts:409-418 and 431-438, comparing `candle.open` and `candle.low` against `estimatedLiquidationPrice`.

## 7. Position Sizing Formula and Risk-Per-Trade Enforcement

Two separate sizing paths — backtest and paper trading. Both enforce `riskPerTrade = equity * riskPerTrade / (entry - stop)` and cap by available capital.

Backtest (apps/worker/src/backtesting/risk/risk-manager.ts:51-78):
```ts
function calculatePositionSize({ equity, entryPrice, stopLoss, riskPerTrade, riskPerUnit = entryPrice - stopLoss }) {
  const riskAmount = equity * riskPerTrade;
  return riskAmount / riskPerUnit;
}
```
Enforced in `evaluateRisk` (apps/worker/src/backtesting/risk/risk-manager.ts:80-148), which checks `maxOpenPositions` (line 99), `maxDailyLoss` (line 112), `maxDrawdown` (line 125), then computes quantity (line 134-140). Default `riskPerTrade = 0.01` (apps/worker/src/backtesting/backtest.config.ts:19).

Backtest engine also caps quantity by affordable cash (apps/worker/src/backtesting/backtest-engine.ts:140-153):
```ts
const affordableQuantity =
  (portfolio.cash / (expectedEntryPrice * (1 + config.slippageRate) * (1 + config.feeRate))) * (1 - 1e-10);
const quantity = Math.min(riskDecision.quantity, affordableQuantity);
```

Paper trading (apps/worker/src/paper-trading/paper-trading.engine.ts:350-354):
```ts
const riskQuantity = equityAtEntry * RISK_PER_TRADE / riskPerUnit;
const capitalPerUnit = executionPrice *
  (next.marketType === "SPOT" ? 1 + next.feeRate : 1 / next.leverage + next.feeRate);
const capitalQuantity = next.cash / capitalPerUnit;
const quantity = Math.min(riskQuantity, capitalQuantity);
```
`RISK_PER_TRADE = 0.01` (apps/worker/src/paper-trading/paper-trading.engine.ts:12). `riskPerUnit` uses slippage-adjusted entry and stop (apps/worker/src/paper-trading/paper-trading.engine.ts:331-335):
```ts
const executionPrice = candle.open * (1 + next.slippageRate);
const stopExecutionPrice = next.pendingStopLoss * (1 - next.slippageRate);
const riskPerUnit =
  executionPrice * (1 + next.feeRate) - stopExecutionPrice * (1 - next.feeRate);
```

Risk-per-trade is enforced as a **pre-entry check only** (quantity derived from risk). There is no intra-trade position-size reduction if the stop widens; the stop is fixed at entry.

Forward-test portfolios (2026-12-11, `apps/worker/src/paper-trading/portfolio-runner.service.ts`) pass
`FORWARD_TEST_RISK` (`riskPerTrade = 1`, `maxDailyLoss = 1`, `maxDrawdown = 1`, from
`packages/trading-core/src/paper/forward-test.ts`) to the same `processAccount` and so to `processPaperCandle`.
A position therefore uses the whole 1,000 USDT account (capped by cash and costs as above) and only its stop
closes it early, as in study 8's replay. Every other paper account still uses `DEFAULT_PAPER_RISK_CONFIG`.

## 8. Train/Test Split or Walk-Forward Logic

**NO.** No train/test split, cross-validation, walk-forward, or out-of-sample logic exists anywhere in the codebase.

Searched: apps/worker/src/backtesting/, apps/worker/src/quantative/, apps/worker/src/paper-trading/, apps/api/. The backtest engine runs a single contiguous historical range (apps/worker/src/backtesting/backtest-engine.ts:98-228) with no partitioning. The API validates a single start/end range. Backtest config (apps/worker/src/backtesting/backtest.config.ts) has no train/test parameters.

## 9. Secrets — git log -p Search for API Keys, Tokens, Passwords

**No real secrets found in project source code.** The only pattern matches are placeholder/example values in dependency documentation inside `pnpm-lock.yaml`, not actual credentials.

Secret-pattern scan (`git --no-pager log -p --all -- '*apps/*' '*packages/*' --grep='checkpoint' --invert-grep`) matched these lines — all are documentation placeholders in dependency files, not project secrets:

| Commit | File (dependency doc) | Matched pattern |
|--------|----------------------|-----------------|
| (pnpm-lock.yaml blob) | `pnpm-lock.yaml` | `OPENAI_API_KEY="your-api-key-goes-here"` |
| (pnpm-lock.yaml blob) | `pnpm-lock.yaml` | `SECRET_KEY="YOURSECRETKEYGOESHERE"` |
| (pnpm-lock.yaml blob) | `pnpm-lock.yaml` | `PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----..."` |

These appear in the `git log -p` output at dependency-package documentation within `pnpm-lock.yaml`, not Trafind source. No `sk_live`, `pk_live`, `AKIA`, `binance_api_key`, `binance_api_secret`, or real `API_KEY`/`API_SECRET`/`PRIVATE_KEY`/`access_token` values were found in `apps/` or `packages/` source files. Secret values are not printed here, per the no-secrets rule.

Note: `.env` files exist locally (`apps/api/.env`, `apps/worker/.env`, `packages/database/.env`) but were excluded from tracking by commit `4e5a5c0 chore: secure environment file tracking`. Their contents were not read or printed.

## 10. Unit Tests That Assert on Numeric Results

Three test files contain numeric assertions. The rest are `console.log`-only smoke tests.

| Test file | Assertion library | Numeric assertions |
|-----------|-------------------|-------------------|
| apps/worker/src/backtesting/tests/test-buy-and-hold-benchmark.ts | `node:assert/strict` | Lines 33-35: `assert.equal(result.quantity, 1000 / 100 * (1 - 1e-10))`, `assert.ok(Math.abs(result.finalEquity - 1200) < 1e-6)`, `assert.ok(Math.abs(result.totalReturn - 20) < 1e-6)` |
| apps/worker/src/backtesting/tests/test-cost-adjusted-risk.ts | `node:assert/strict` | Lines 52-54: `assert.equal(result.trades.length, 1)`, `assert.ok(result.trades[0].pnl >= -10)`, `assert.ok(result.trades[0].pnl < 0)` |
| apps/worker/src/backtesting/tests/test-ema-trend-pullback.unit.ts | `node:assert/strict` | Lines 38-60: `assert.equal(entrySignal.action, "BUY")`, `assert.equal(entrySignal.stopLoss, entryCandles[entryCandles.length - 1].close - 2 * currentATR)`, `assert.equal(...action, "HOLD")`, `assert.equal(...action, "SELL")` |

Test files with **no numeric assertions** (console.log only):
- apps/worker/src/backtesting/tests/test-risk-manager.ts
- apps/worker/src/backtesting/tests/test-backtest-engine.ts
- apps/worker/src/backtesting/tests/test-backtest-runner.ts
- apps/worker/src/backtesting/tests/test-execution.ts
- apps/worker/src/backtesting/tests/test-portfolio.ts
- apps/worker/src/backtesting/tests/test-performance-analyzer.ts
- apps/worker/src/backtesting/tests/test-historical-loader.ts
- apps/worker/src/backtesting/tests/test-performance-json.ts
- apps/worker/src/backtesting/tests/test-range-backtest.ts
- apps/api/src/tests/security.test.ts
- apps/api/src/tests/paper-trading-metrics.test.ts
- apps/worker/src/paper-trading/tests/test-paper-trading.engine.ts
- apps/worker/src/paper-trading/tests/test-paper-trading.catchup.ts
- apps/worker/src/paper-trading/tests/test-paper-trading.persistence.ts
- All `apps/worker/src/services/tests/*`, `apps/worker/src/clients/tests/*`, `apps/worker/src/utils/tests/*`

No test runner (Vitest/Jest) is configured; tests are manual `tsx` scripts invoked via the worker `test` script (apps/worker/package.json:16).