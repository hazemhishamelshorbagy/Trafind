/**
 * What: Real daily returns for Lina's calibration: each day's 20 Futures coins with the most USDT
 * volume over the 30 days before it, from 2021-01-01 to 2026-11-30, read from the measurement 1
 * cache (apps/worker/.study-cache/measure-1/days).
 * Why: Generator 1 of Revision 5, section 6.9. The dates lie inside the discovery window and
 * never in a holdout; signals in the calibration are random, so no behaviour is read.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CACHE_ROOT } from "./paths.js";

const DAY_MS = 86_400_000;
const DAILY = join(CACHE_ROOT, "measure-1", "days");
const FIRST = Date.parse("2021-01-01T00:00:00Z");
const LAST = Date.parse("2026-11-30T00:00:00Z");

/** Each day's 20 coins with the most USDT volume over the 30 days before it, and their returns. */
export function realRows(): { rows: number[][]; hash: string; coins: number } {
  const files = readdirSync(DAILY).filter((name) => name.endsWith(".json"));
  const series = files.map((file) => {
    const { days } = JSON.parse(readFileSync(join(DAILY, file), "utf8")) as { days: [number, number, number][] };
    return new Map(days.map(([time, close, volume]) => [time, { close, volume }]));
  });
  const rows: number[][] = [];
  for (let day = FIRST; day <= LAST; day += DAY_MS) {
    const ranked: [number, number][] = [];
    for (const coin of series) {
      const today = coin.get(day);
      const before = coin.get(day - DAY_MS);
      if (!today || !before || !(before.close > 0)) continue;
      let volume = 0;
      let seen = 0;
      for (let back = 1; back <= 30; back++) {
        const earlier = coin.get(day - back * DAY_MS);
        if (earlier) {
          volume += earlier.volume;
          seen++;
        }
      }
      if (seen < 30) continue;
      ranked.push([volume, today.close / before.close - 1]);
    }
    ranked.sort((a, b) => b[0] - a[0]);
    rows.push(ranked.slice(0, 20).map(([, value]) => value));
  }
  const hash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
  return { rows, hash, coins: files.length };
}

