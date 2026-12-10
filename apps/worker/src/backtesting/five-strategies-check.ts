/**
 * What: Checks the entries of study 6 with separate indicator code, without the trading engine.
 * Why: A result is trusted only after other code agrees with it.
 *
 *   npx tsx src/backtesting/five-strategies-check.ts <candidate> [<candidate> ...]
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadHistoryCandles } from "./study-history.js";

const CACHE = fileURLToPath(new URL("../../.study-cache/study-6/", import.meta.url));
const RANGE = { start: Date.parse("2020-09-15"), end: Date.parse("2026-12-10") };

interface Bar {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

function join(bars: Bar[], ms: number): Bar[] {
  const out: Bar[] = [];
  for (let i = 0; i < bars.length; ) {
    const n = ms / 900_000;
    const part = bars.slice(i, i + n);
    if (bars[i].t % ms !== 0 || part.length < n || part[n - 1].t !== bars[i].t + ms - 900_000) {
      i++;
      continue;
    }
    out.push({ t: bars[i].t, o: part[0].o, h: Math.max(...part.map((b) => b.h)), l: Math.min(...part.map((b) => b.l)), c: part[n - 1].c });
    i += n;
  }
  return out;
}

const lastIndex = (bars: Bar[], ok: (bar: Bar) => boolean) => {
  let i = bars.length - 1;
  while (i >= 0 && !ok(bars[i])) i--;
  return i;
};
const ema = (xs: number[], n: number) => {
  let v = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const out = [v];
  for (let i = n; i < xs.length; i++) out.push((v = (xs[i] - v) * (2 / (n + 1)) + v));
  return out;
};
const wilder = (xs: number[], n: number) => {
  let v = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const out = [v];
  for (let i = n; i < xs.length; i++) out.push((v = (v * (n - 1) + xs[i]) / n));
  return out;
};
const tr = (b: Bar[]) => b.slice(1).map((x, i) => Math.max(x.h, b[i].c) - Math.min(x.l, b[i].c));
const atr = (b: Bar[]) => wilder(tr(b), 14).at(-1)!;
function adx(b: Bar[]) {
  const up = b.slice(1).map((x, i) => x.h - b[i].h);
  const dn = b.slice(1).map((x, i) => b[i].l - x.l);
  const p = wilder(up.map((u, i) => (u > dn[i] && u > 0 ? u : 0)), 14);
  const m = wilder(dn.map((d, i) => (d > up[i] && d > 0 ? d : 0)), 14);
  const r = wilder(tr(b), 14);
  return wilder(r.map((x, i) => (x === 0 || p[i] + m[i] === 0 ? 0 : (100 * Math.abs(p[i] - m[i])) / (p[i] + m[i]))), 14).at(-1)!;
}
function rsi(xs: number[], n: number) {
  const ch = xs.slice(1).map((x, i) => x - xs[i]);
  const g = wilder(ch.map((c) => Math.max(c, 0)), n);
  const l = wilder(ch.map((c) => Math.max(-c, 0)), n);
  return g.map((x, i) => (x === 0 && l[i] === 0 ? 50 : l[i] === 0 ? 100 : 100 - 100 / (1 + x / l[i])));
}
const band = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  return { m, up: m + 2 * sd, lo: m - 2 * sd, sd };
};
function slope4h(h4: Bar[], time: number) {
  const k = lastIndex(h4, (b) => b.t + 14_400_000 <= time);
  if (k < 99) return null;
  const e = ema(h4.slice(Math.max(0, k - 249), k + 1).map((b) => b.c), 50);
  return { s: e.at(-1)! / e.at(-6)! - 1, a: adx(h4.slice(Math.max(0, k - 249), k + 1)) };
}

interface Trade {
  symbol: string;
  side: "LONG" | "SHORT";
  entryTime: string;
}

function checkEntry(name: string, bars: Bar[], h4: Bar[], d1: Bar[], i: number, side: number): boolean {
  const w = (n: number) => bars.slice(i + 1 - n, i + 1);
  const closes = (n: number) => w(n).map((b) => b.c);
  const close = bars[i].c;
  const end = bars[i].t + (bars[1].t - bars[0].t);
  if (name.startsWith("1-")) {
    const xs = closes(500);
    const f = ema(xs, 25), s = ema(xs, 100);
    const g = (k: number) => f.at(-1 - k)! - s.at(-1 - k)!;
    const hi = slope4h(h4, end);
    const r = rsi(closes(200), 14);
    const ranges = wilder(tr(w(500)), 14);
    const sorted = ranges.slice(-20).sort((a, b) => a - b);
    return (
      side * g(0) > 0 && side * g(1) > 0 && side * g(2) <= 0 && hi !== null && adx(w(200)) >= 25 && side * hi.s > 0 &&
      side * (r.at(-1)! - 50) > 5 && side * (r.at(-1)! - r.at(-4)!) > 0 && ranges.at(-1)! > 0.5 * ((sorted[9] + sorted[10]) / 2)
    );
  }
  if (name.startsWith("2")) {
    const prev = band(closes(21).slice(0, 20));
    const now = band(closes(20));
    const z = (bars[i - 1].c - prev.m) / prev.sd;
    const xs = closes(208);
    const macd = ema(xs, 12).slice(14).map((v, k) => v - ema(xs, 26)[k]);
    const sig = ema(macd, 9);
    const hist = sig.map((v, k) => macd[k + 8] - v);
    const turned = side * (hist.at(-1)! - hist.at(-2)!) > 0 && (name.startsWith("2b") || side * (hist.at(-2)! - hist.at(-3)!) > 0);
    const dist = side * (now.m - close);
    return side * z < -2.5 && side * (close - (side === 1 ? now.lo : now.up)) > 0 && turned && dist > 0 &&
      dist <= 2.5 * atr(w(208)) && adx(w(208)) < 25 && slope4h(h4, end) !== null;
  }
  if (name.startsWith("4")) {
    const higher = name.endsWith("4h") ? d1 : h4;
    const ms = name.endsWith("4h") ? 86_400_000 : 14_400_000;
    const k = lastIndex(higher, (b) => b.t + ms <= end);
    const hw = higher.slice(Math.max(0, k - 249), k + 1);
    if (hw.length < 100) return false;
    const e = ema(hw.map((b) => b.c), 50);
    const s = e.at(-1)! / e.at(-6)! - 1;
    const widths = Array.from({ length: 100 }, (_, j) => {
      const b = band(bars.slice(i - 100 - 19 + j, i - 100 + j + 1).map((x) => x.c));
      return (b.up - b.lo) / b.m;
    });
    const rank = widths.filter((x) => x < widths.at(-1)!).length;
    const now = band(closes(20));
    return adx(hw) >= 25 && side * s > 0 && rank < 20 && side * (close - (side === 1 ? now.up : now.lo)) > 0;
  }
  if (name.startsWith("5")) {
    const avg = closes(200).reduce((a, b) => a + b, 0) / 200;
    return rsi(closes(50), 2).at(-1)! < 5 && close > avg;
  }
  return true;
}

for (const name of process.argv.slice(2)) {
  const [, market, interval] = name.split("-");
  const result = JSON.parse(readFileSync(`${CACHE}result-${name}.json`, "utf8"));
  let checked = 0;
  const wrong: string[] = [];
  for (const symbol of ["SOLUSDT", "BTCUSDT", "ETHUSDT", "BNBUSDT", "XRPUSDT"]) {
    const q = loadHistoryCandles(symbol, market === "spot" ? "SPOT" : "USD_M_FUTURES", "15m", RANGE).candles.map(
      (c): Bar => ({ t: c.openTime.getTime(), o: c.open, h: c.high, l: c.low, c: c.close }),
    );
    const ms = { "15m": 900_000, "1h": 3_600_000, "4h": 14_400_000 }[interval as "1h"];
    const bars = ms === 900_000 ? q : join(q, ms);
    const h4 = join(q, 14_400_000);
    const d1 = name.startsWith("4") && interval === "4h" ? join(q, 86_400_000) : [];
    const index = new Map(bars.map((b, k) => [b.t, k]));
    for (const period of ["long", "short"]) {
      for (const trade of result.periods[period].double.list as Trade[]) {
        if (trade.symbol !== symbol) continue;
        const entry = Date.parse(trade.entryTime);
        // The fill is at the first open after the signal candle closed.
        const signal = index.get(entry - ms);
        checked++;
        if (signal === undefined || !checkEntry(name, bars, h4, d1, signal, trade.side === "LONG" ? 1 : -1)) {
          wrong.push(`${symbol} ${trade.side} ${trade.entryTime}`);
        }
      }
    }
  }
  console.log(name, "entries checked", checked, "not confirmed", wrong.length, wrong.slice(0, 5).join(", "));
}
