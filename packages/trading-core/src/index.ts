/**
 * What: Public API of the shared trading core.
 * Why: Backtesting, paper trading, and future live trading must run the same
 * strategy, risk, and fill logic, so it lives here with no database or
 * network dependencies.
 */
export * from "./indicators/adx.js";
export * from "./indicators/atr.js";
export * from "./indicators/bollinger-bands.js";
export * from "./indicators/futures-positioning.js";
export * from "./indicators/macd.js";
export * from "./indicators/market-features.js";
export * from "./indicators/moving-averages.js";
export * from "./indicators/returns.js";
export * from "./indicators/rsi.js";
export * from "./indicators/volatility.js";

export * from "./backtesting/backtest.types.js";
export * from "./backtesting/backtest.config.js";
export * from "./backtesting/backtest-engine.js";
export * from "./backtesting/backtest-runner.js";
export * from "./backtesting/buy-and-hold-benchmark.js";
export * from "./backtesting/execution-simulator.js";
export * from "./backtesting/performance.types.js";
export * from "./backtesting/performance-analyzer.js";
export * from "./backtesting/trade-metrics.js";
export * from "./backtesting/multiple-testing.js";
export * from "./research/study-spec.js";
export * from "./research/statistics.js";
export * from "./research/behaviour.js";
export * from "./research/decision.js";
export * from "./research/features.js";
export * from "./research/strategy-spec.js";
export * from "./research/strategy-grid.js";
export * from "./research/lina-rules.js";
export * from "./research/measurement-block.js";
export * from "./research/behaviour-spec.js";
export * from "./research/behaviour-compiler.js";
export * from "./research/lina-statistics.js";
export * from "./research/alpha-ledger.js";
export * from "./research/lina-calibration.js";
export * from "./research/lina-lineage.js";
export * from "./research/lina-directions.js";
export * from "./research/lina-prescreen.js";
export * from "./research/lina-journal.js";
export * from "./research/lina-ledger.js";
export * from "./research/lina-recorder.js";
export * from "./research/lina-holdouts.js";
export * from "./research/lina-loop.js";
export * from "./research/lina-rounds.js";

export * from "./strategies/ema-trend-pullback.strategy.js";
export * from "./strategies/positioning.strategy.js";
export * from "./strategies/regime.strategy.js";
export * from "./strategies/relative-momentum.strategy.js";
export * from "./strategies/strategy-registry.js";
export * from "./strategies/weekly-momentum.strategy.js";
export * from "./strategies/weekly-long-short.strategy.js";
export * from "./strategies/time-series-momentum.js";
export * from "./strategies/new-listing-short.strategy.js";
export * from "./config/futures-universe.js";
export * from "./strategies/trend-ensemble.strategy.js";
export * from "./strategies/trend-following.strategy.js";
export * from "./strategies/grid.strategy.js";

export * from "./paper/risk-metrics.js";
export * from "./paper/signal-candles.js";
export * from "./paper/symbol-rules.js";
export * from "./paper/paper-trading.engine.js";
export * from "./paper/forward-test.js";
export * from "./paper/forward-test-replay.js";
export * from "./paper/forward-test-progress.js";

export * from "./config/candle-intervals.js";
export * from "./config/trading-symbols.js";
export * from "./market/market-report.js";
export * from "./market/carry-report.js";
export * from "./market/market-regime.js";
