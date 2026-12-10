/**
 * What: Checks study 7 with separate code: one shared portfolio, simulated without the engine.
 * Why: The study runs one engine account per coin, which only approximates one shared portfolio.
 * This shows how far apart they are, and whether every purchase was among the four strongest.
 *
 *   npx tsx src/backtesting/weekly-momentum-check.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-7/", import.meta.url));
const HISTORY = fileURLToPath(new URL("../../.study-cache/study-6/", import.meta.url));
const DAY = 86_400_000;
const STARTS = ["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10", "2026-12-10"];
type Row = [number, number, number, number, number, number];

const universe = JSON.parse(readFileSync(`${CACHE}universe.json`, "utf8")) as Record<string, string[]>;
const result = JSON.parse(readFileSync(`${CACHE}result.json`, "utf8"));

/** Closes by day, ending at the first gap of more than 3 days; short gaps keep the last close. */
function load(symbol: string, block: number) {
  const from = new Date(Date.parse(STARTS[block]) - 60 * DAY).toISOString().slice(0, 10);
  const rows = JSON.parse(readFileSync(`${HISTORY}${symbol}-SPOT-1d-${from}.json`, "utf8")) as Row[];
  const days = new Map<number, Row>();
  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i][0] - rows[i - 1][0] > 4 * DAY) break;
    for (let t = i > 0 ? rows[i - 1][0] + DAY : rows[i][0]; t < rows[i][0]; t += DAY) {
      const c = rows[i - 1][4];
      days.set(t, [t, c, c, c, c, 0]);
    }
    days.set(rows[i][0], rows[i]);
  }
  return days;
}

function simulate(block: number, volTarget: number | null, fee: number, slip: number) {
  const start = Date.parse(STARTS[block]);
  const end = Date.parse(STARTS[block + 1]);
  const coins = new Map(universe[STARTS[block]].map((s) => [s, load(s, block)]));
  let cash = 1000;
  const qty = new Map<string, number>();
  const buys: string[] = [];
  let chosen = new Map<string, number>();
  const value = (day: number, price: (r: Row) => number) =>
    cash + [...qty].reduce((sum, [s, q]) => { const r = coins.get(s)!.get(day); return sum + (r ? q * price(r) : 0); }, 0);
  for (let day = start; day < end; day += DAY) {
    // A coin with no candle today has stopped: sell at its last close.
    for (const [s, q] of qty) {
      if (!coins.get(s)!.get(day)) {
        const last = [...coins.get(s)!.values()].filter((r) => r[0] < day).at(-1)!;
        cash += q * last[4] * (1 - slip) * (1 - fee);
        qty.delete(s);
      }
    }
    const weekday = new Date(day).getUTCDay();
    if (weekday === 1 && day > start) {
      // Trade at Monday's open toward last Sunday's choice.
      const equity = value(day, (r) => r[1]);
      for (const [s, q] of [...qty]) {
        const r = coins.get(s)!.get(day)!;
        const want = (chosen.get(s) ?? 0) * equity;
        const held = q * r[1];
        if (!chosen.has(s)) {
          cash += q * r[1] * (1 - slip) * (1 - fee);
          qty.delete(s);
        } else if (Math.abs(held - want) > 0.25 * want) {
          const dq = (want - held) / r[1];
          const price = r[1] * (dq > 0 ? 1 + slip : 1 - slip);
          cash -= dq * price + Math.abs(dq * price) * fee;
          qty.set(s, q + dq);
        }
      }
      for (const [s, share] of chosen) {
        const r = coins.get(s)!.get(day);
        if (qty.has(s) || !r) continue;
        const price = r[1] * (1 + slip);
        const q = (share * equity) / (price * (1 + fee));
        cash -= q * price * (1 + fee);
        qty.set(s, q);
        buys.push(`${s} ${new Date(day).toISOString().slice(0, 10)}`);
      }
    }
    if (weekday === 0) {
      const scores: [string, number, number][] = [];
      for (const [s, d] of coins) {
        const closes: number[] = [];
        for (let t = day - 30 * DAY; t <= day; t += DAY) { const r = d.get(t); if (r) closes.push(r[4]); }
        if (closes.length < 31 || ![...d.keys()].some((t) => t <= day - 30 * DAY)) continue;
        const score = closes[30] / closes[9] - 1;
        const lr = closes.slice(1).map((c, i) => Math.log(c / closes[i]));
        const m = lr.reduce((a, b) => a + b, 0) / 30;
        const vol = Math.sqrt((lr.reduce((a, b) => a + (b - m) ** 2, 0) / 29) * 365);
        scores.push([s, score, volTarget === null ? 0.25 : 0.25 * Math.min(1, volTarget / vol)]);
      }
      chosen = new Map(scores.filter(([, x]) => x > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([s, , w]) => [s, w]));
    }
  }
  const last = end - DAY;
  for (const [s, q] of qty) {
    const r = [...coins.get(s)!.values()].filter((x) => x[0] <= last).at(-1)!;
    cash += q * r[4] * (1 - slip) * (1 - fee);
  }
  return { ret: cash / 1000 - 1, buys };
}

for (const [name, vol] of [["A", null], ["B", 0.8]] as const) {
  for (const [period, blocks] of [["long", [0, 1, 2, 3]], ["short", [4, 5, 6, 7]]] as const) {
    const study = result[name].periods[period].double;
    const runs = blocks.map((b) => simulate(b, vol, 0.002, 0.001));
    const ours = new Set<string>(study.list.map((t: { symbol: string; entryTime: string }) => `${t.symbol} ${t.entryTime.slice(0, 10)}`));
    const theirs = new Set(runs.flatMap((r) => r.buys));
    const missing = [...ours].filter((x) => !theirs.has(x));
    const extra = [...theirs].filter((x) => !ours.has(x));
    console.log(
      name, period,
      "study blocks", study.blocks.map((x: number) => (100 * x).toFixed(1)).join(" "),
      "| shared portfolio", runs.map((r) => (100 * r.ret).toFixed(1)).join(" "),
      "| sum", (100 * runs.reduce((a, r) => a + r.ret, 0)).toFixed(1) + "%",
      "| buys", ours.size, "same", ours.size - missing.length, "only study", missing.length, "only check", extra.length, missing.slice(0, 3).join(", "), extra.slice(0, 3).join(", "),
    );
  }
}
