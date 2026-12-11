/**
 * What: Checks study 11's candidate A with separate arithmetic: each coin's funding added
 * directly, without study 5's carry code.
 * Why: A wrong window or a missed cost would make the study's result fiction.
 *
 *   npx tsx src/backtesting/carry-universe-check.ts
 */
import { readFileSync } from "node:fs";
import { BLOCK_STARTS, loadCoin } from "./long-short-study.js";
const spot: Record<string, Record<string, string | null>> = JSON.parse(readFileSync(new URL("../../.study-cache/study-11/spot.json", import.meta.url), "utf8"));
const YEAR = 365 * 864e5;
for (let b = 0; b < 8; b++) {
  const start = Date.parse(BLOCK_STARTS[b]);
  const end = Date.parse(b === 3 ? "2024-12-10" : (BLOCK_STARTS[b + 1] ?? "2026-12-10"));
  const ys: number[] = [];
  for (const [sym, name] of Object.entries(spot[BLOCK_STARTS[b]])) {
    if (!name) continue;
    const c = loadCoin(sym, b);
    const coinEnd = Math.min(end, (c.hourly.at(-1)?.closeTime.getTime() ?? start) + 1);
    const ev = [...c.funding.entries()].filter(([t]) => t >= start && t < coinEnd).sort((x, y) => x[0] - y[0]);
    // rates after the first event, less 0.5% round trip, on twice the position, plus cash after the end
    const income = ev.slice(1).reduce((s, [, r]) => s + r, 0) - 0.005;
    const profit = income / 2 + 0.04 * ((end - coinEnd) / YEAR);
    ys.push(profit * (YEAR / (end - start)));
  }
  console.log(BLOCK_STARTS[b], (100 * ys.reduce((s, v) => s + v, 0) / ys.length).toFixed(1) + "%");
}
