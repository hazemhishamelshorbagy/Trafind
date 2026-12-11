/**
 * What: Gate 1 of the discovery engine: runs the 30-day trend written as a StrategySpec on study
 * 12's coins and cached data, and compares it with study 12's stored result.
 * Why: A generated strategy is trusted only if the compiler reproduces a hand-written study to
 * the cent. Needs study 8's cache (apps/worker/.study-cache/study-8); no database.
 *
 *   npx tsx apps/worker/src/research/check-compiler.ts
 */
import { compileStrategy, signalOnly, type StrategySpec } from "@trafind/trading-core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RESULTS_ROOT } from "./paths.js";
import { loadFuturesBlocks } from "./universe.js";
import { FUTURES_COSTS, runGroups } from "../backtesting/study-runner.js";
const spec: StrategySpec = { version: 1, candles: "1d", decideEvery: "week", lookback: 31,
  long: { left: { f: "return", candles: 30 }, op: ">", right: 0 }, short: { left: { f: "return", candles: 30 }, op: "<", right: 0 }, stop: { percent: 0.5 } };
// 31 days of warm-up, as study 12: no ranking from before a block's eve.
const groups = loadFuturesBlocks({ start: "2021-01-01", end: "2026-12-10" }, 31);
const stored = JSON.parse(readFileSync(join(RESULTS_ROOT, "12", "decision-development.json"), "utf8")).candidates["Own trend 30 days, weekly"].evidence;
const account = runGroups(groups, () => compileStrategy(spec, "USD_M_FUTURES"), FUTURES_COSTS.double);
const signal = runGroups(groups, () => compileStrategy(spec, "USD_M_FUTURES"), signalOnly(FUTURES_COSTS.double));
console.log("account", account.profit, "stored", stored.netDouble, "diff", account.profit - stored.netDouble, "trades", account.trades.length, "stored", stored.sample);
console.log("signal ", signal.profit, "stored", stored.signalNetDouble, "diff", signal.profit - stored.signalNetDouble);
const same = Math.abs(account.profit - stored.netDouble) < 1e-6 && Math.abs(signal.profit - stored.signalNetDouble) < 1e-6 && account.trades.length === stored.sample;
console.log(same ? "Gate 1 passed: the compiled spec matches study 12." : "Gate 1 FAILED: the compiled spec differs from study 12.");
if (!same) process.exitCode = 1;
