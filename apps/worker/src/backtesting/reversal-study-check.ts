/**
 * What: Checks study 10 with separate code: its own reversed ranking, daily or weekly, and a
 * simple per-coin simulation read straight from the downloaded files, without the engine.
 * Why: A wrong side, a fill a day early, or funding with the wrong sign would make the
 * study's result fiction. This compares every position and each block's return. It is a copy
 * of study 8's check, so that one stays as it was run.
 *
 *   npx tsx src/backtesting/reversal-study-check.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-8/", import.meta.url));
const RESULT = fileURLToPath(new URL("../../.study-cache/study-10/result.json", import.meta.url));
const HISTORY = fileURLToPath(new URL("../../.study-cache/study-6/", import.meta.url));
const H = 3_600_000;
const DAY = 24 * H;
const STARTS = ["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01", "2024-12-10", "2025-06-10", "2025-12-10", "2026-06-10", "2026-12-10"];
const END = (block: number) => Date.parse(block === 3 ? "2024-12-10" : STARTS[block + 1]);
type Row = [number, number, number, number, number, number];
type Trade = { symbol: string; side: "LONG" | "SHORT"; entryTime: string; entryPrice: number; exitReason: string; pnl: number };

const universe = JSON.parse(readFileSync(`${CACHE}universe.json`, "utf8")) as Record<string, string[]>;
const result = JSON.parse(readFileSync(RESULT, "utf8"));

/** Hourly rows with gaps filled by the last close, ending at the first 73 hours without trading, whole days only. */
function load(symbol: string, block: number) {
  const from = new Date(Date.parse(STARTS[block]) - 35 * DAY).toISOString().slice(0, 10);
  const rows = JSON.parse(readFileSync(`${HISTORY}${symbol}-USD_M_FUTURES-1h-${from}.json`, "utf8")) as Row[];
  const hours: Row[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i][0] - rows[i - 1][0] > 73 * H) break;
    for (let t = i > 0 ? rows[i - 1][0] + H : rows[i][0]; t < rows[i][0]; t += H) {
      const c = rows[i - 1][4];
      hours.push([t, c, c, c, c, 0]);
    }
    hours.push(rows[i]);
  }
  // Stop at the first 73 hours in a row without volume.
  for (let i = 0, quiet = 0; i < hours.length; i++) {
    quiet = hours[i][5] === 0 ? quiet + 1 : 0;
    if (quiet > 72) {
      hours.splice(i - quiet + 1);
      break;
    }
  }
  while (hours.length && hours[0][0] % DAY !== 0) hours.shift();
  while (hours.length && (hours[hours.length - 1][0] + H) % DAY !== 0) hours.pop();
  const funding = new Map(JSON.parse(readFileSync(`${HISTORY}${symbol}-funding-${from}.json`, "utf8")) as [number, number][]);
  return { hours, funding };
}

function simulate(block: number, lookback: number, perSide: number, daily: boolean, fee: number, slip: number) {
  const start = Date.parse(STARTS[block]);
  const end = END(block);
  const coins = new Map(universe[STARTS[block]].map((s) => [s, load(s, block)]));
  // Daily close: the close of each day's last hour.
  const closes = new Map([...coins].map(([s, { hours }]) => [s, new Map(hours.filter((r) => (r[0] + H) % DAY === 0).map((r) => [r[0] + H - 1, r[4]]))]));
  const sundays = [...new Set([...closes.values()].flatMap((m) => [...m.keys()]))].filter((t) => daily || new Date(t).getUTCDay() === 0).sort((a, b) => a - b);
  const days = daily ? 1 : 7;
  const choice = new Map<number, Map<string, number>>();
  for (const t of sundays) {
    const scores = [...closes].flatMap(([s, m]) => {
      const now = m.get(t);
      const then = m.get(t - lookback * DAY);
      return now !== undefined && then !== undefined && then > 0 ? [[s, now / then - 1] as const] : [];
    });
    if (scores.length < 2 * perSide) continue;
    scores.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const pick = new Map<string, number>();
    // Reversal: the highest scores are sold and the lowest bought.
    for (const [s] of scores.slice(0, perSide)) pick.set(s, -1);
    for (const [s] of scores.slice(-perSide)) pick.set(s, 1);
    choice.set(t, pick);
  }
  const wanted = (s: string, t: number) => {
    let last: number | undefined;
    for (let i = sundays.length - 1; i >= 0; i--) {
      if (sundays[i] <= t && choice.has(sundays[i])) {
        last = sundays[i];
        break;
      }
    }
    return last === undefined || t - last >= days * DAY ? 0 : (choice.get(last)!.get(s) ?? 0);
  };

  let profit = 0;
  let stops = 0;
  const entries: string[] = [];
  for (const [s, { hours, funding }] of coins) {
    const used = hours.filter((r) => r[0] >= start && r[0] < end);
    if (used.length < 2) continue;
    let cash = 1000;
    let side = 0;
    let qty = 0;
    let entry = 0;
    let stop = 0;
    let stopAt = 0; // the stop of the pending entry, set at the signal's close
    let pending = 0; // side wanted at this hour's open; 0 with an open position means close
    let act = false;
    for (let i = 0; i < used.length; i++) {
      const [t, open, high, low, close] = used[i];
      if (side !== 0 && funding.has(t)) cash += -side * qty * open * funding.get(t)!;
      if (act) {
        if (side !== 0) {
          const price = open * (1 - side * slip);
          cash += side * (price - entry) * qty - price * qty * fee;
          side = 0;
        } else if (pending !== 0) {
          entry = open * (1 + pending * slip);
          qty = cash / (entry * (1 + fee));
          cash -= entry * qty * fee;
          side = pending;
          stop = stopAt;
          entries.push(`${s} ${side > 0 ? "LONG" : "SHORT"} ${new Date(t).toISOString().slice(0, 13)}`);
        }
        act = false;
      }
      // The emergency stop, during the hour; a gap past it fills at the open.
      if (side !== 0 && (side > 0 ? low <= stop : high >= stop)) {
        const price = (side > 0 ? Math.min(open, stop) : Math.max(open, stop)) * (1 - side * slip);
        cash += side * (price - entry) * qty - price * qty * fee;
        side = 0;
        stops++;
      }
      // The signal at this hour's close.
      const want = wanted(s, t + H - 1);
      if (want !== side) {
        act = true;
        pending = side !== 0 ? 0 : want;
        stopAt = close * (1 - want * 0.5);
      }
    }
    if (side !== 0) {
      const price = used[used.length - 1][4] * (1 - side * slip);
      cash += side * (price - entry) * qty - price * qty * fee;
    }
    profit += cash - 1000;
  }
  return { ret: profit / (2 * perSide * 1000), entries, stops };
}

const SETTINGS = { A: [1, true], B: [7, false] } as const;
for (const [name, [lookback, daily]] of Object.entries(SETTINGS)) {
  for (const [period, blocks] of [["long", [0, 1, 2, 3]], ["short", [4, 5, 6, 7]]] as const) {
    const study = result[name].periods[period].double;
    const runs = blocks.map((b) => simulate(b, lookback, 4, daily, 0.001, 0.001));
    const ours = new Set<string>(study.list.map((t: Trade) => `${t.symbol} ${t.side} ${t.entryTime.slice(0, 13)}`));
    const theirs = new Set(runs.flatMap((r) => r.entries));
    const missing = [...ours].filter((x) => !theirs.has(x));
    const extra = [...theirs].filter((x) => !ours.has(x));
    const stops = study.list.filter((t: Trade) => t.exitReason === "STOP_LOSS").length;
    console.log(
      name, period,
      "| study blocks", study.blocks.map((x: number) => (100 * x).toFixed(2)).join(" "),
      "| check", runs.map((r) => (100 * r.ret).toFixed(2)).join(" "),
      "| entries", ours.size, "same", ours.size - missing.length, "only study", missing.length, "only check", extra.length,
      "| study stops", stops, "check stops", runs.reduce((a, r) => a + r.stops, 0),
      missing.slice(0, 3).join(", "), extra.slice(0, 3).join(", "),
    );
  }
}
