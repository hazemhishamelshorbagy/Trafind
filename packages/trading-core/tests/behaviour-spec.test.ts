/**
 * What: Tests Lina's hypothesis language, its compiler and the measurement blocks (phase C1).
 * Why: Revision 5 lists what C1 must prove: no lookahead; equivalent specs hash the same; a
 * loss never passes the cap; a block without the cap is refused.
 */
import { describe, expect, test } from "vitest";
import {
  behaviourSpecId,
  behaviourSpecLookback,
  behaviourSpecSignals,
  compileBehaviourSpec,
  DOUBLE_ROUND_TRIP,
  findMeasurementBlock,
  measureBehaviour,
  measureBehaviourSpec,
  relativeLossBound,
  seededRandom,
  validateBehaviourSpec,
  type BehaviourSpec,
  type BehaviourStep,
  type Candle,
  type SpecSeries,
} from "../src/index.js";

const HOUR = 3_600_000;
const START = Date.parse("2024-01-01T00:00:00Z");

function walk(symbol: string, count: number, seed: number, drift = 0, step = 0.02): SpecSeries {
  const random = seededRandom(seed);
  const candles: Candle[] = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const open = price;
    const close = Math.max(0.01, open * (1 + drift + (random() - 0.5) * 2 * step));
    const high = Math.max(open, close) * (1 + random() * step);
    const low = Math.min(open, close) * (1 - random() * step);
    const openTime = new Date(START + i * HOUR);
    candles.push({ openTime, closeTime: new Date(openTime.getTime() + HOUR - 1), open, high, low, close, volume: 100 + random() * 900 });
    price = close;
  }
  const funding: [number, number][] = [];
  for (let time = START; time < START + count * HOUR; time += 8 * HOUR) funding.push([time, (random() - 0.4) * 0.003]);
  const openInterest: [number, number][] = candles
    .filter((_, i) => i % 7 !== 3)
    .map(({ openTime }) => [openTime.getTime() + 5 * 60_000, 1e6 * (1 + random())]);
  return { symbol, candles, funding, openInterest };
}

const measurement = (market: "SPOT" | "USD_M_FUTURES", primary = "net") =>
  findMeasurementBlock(`m-${market === "SPOT" ? "spot" : "futures"}-${primary}-v2`)!;

function spec(change: Partial<BehaviourSpec> = {}): BehaviourSpec {
  return {
    version: 1,
    market: "USD_M_FUTURES",
    candles: "1h",
    scope: { universe: "top-20-futures-volume" },
    side: "long",
    horizon: 6,
    factors: [[{ when: { cmp: "<", left: { in: "return", n: 6 }, right: { const: -0.03 } } }]],
    measurement: measurement("USD_M_FUTURES"),
    ...change,
  };
}

const step = (when: BehaviourStep["when"], after?: BehaviourStep["after"]): BehaviourStep => (after ? { when, after } : { when });

/** Specs that between them use every input, operator, sequence step and regime. */
const EVERY_PART: BehaviourSpec[] = [
  spec({
    factors: [[
      step({ and: [
        { cmp: ">", left: { in: "body_share" }, right: { const: 0.2 } },
        { cmp: ">", left: { in: "direction" }, right: { const: 0 } },
        { cmp: "<", left: { in: "upper_wick" }, right: { const: 0.9 } },
      ] }),
      step({ cmp: ">", left: { in: "rel_volume", n: 20 }, right: { const: 0.7 } }, { min: 1, max: 3 }),
      step({ cmp: "<", left: { in: "rsi", n: 14 }, right: { const: 90 } }, { min: 1, max: 2 }),
    ]],
    regime: { trend: "down", funding: "extreme" },
  }),
  spec({
    side: "short",
    factors: [[step({ and: [
      { cmp: ">", left: { op: "zscore", of: { in: "close" }, n: 20 }, right: { const: 0.5 } },
      { cmp: ">", left: { op: "rank", of: { in: "return", n: 6 } }, right: { const: 0.5 } },
      { cmp: ">", left: { in: "funding_mean", events: 3 }, right: { in: "funding_last" } },
      { cmp: ">", left: { in: "oi_change", n: 5 }, right: { const: -0.5 } },
    ] })]],
    regime: { funding: "positive", trend: "down" },
  }),
  spec({
    factors: [[step({ and: [
      { cmp: ">", left: { op: "ratio", left: { in: "close" }, right: { op: "max", of: { op: "lag", of: { in: "high" }, n: 2 }, n: 10 } }, right: { const: 0.97 } },
      { cmp: "<", left: { op: "diff", left: { in: "ema", n: 10 }, right: { in: "ema", n: 50 } }, right: { const: 5 } },
      { cmp: ">", left: { op: "std", of: { in: "volume" }, n: 10 }, right: { op: "min", of: { in: "atr", n: 14 }, n: 5 } },
      { cmp: "<", left: { in: "run_length" }, right: { op: "mean", of: { in: "volatility", n: 20 }, n: 10 } },
    ] })]],
    regime: { volatility: "low", volume: "low", funding: "negative" },
  }),
  spec({
    market: "SPOT",
    measurement: measurement("SPOT", "hit-rate"),
    factors: [[step({ and: [
      { cmp: ">", left: { in: "engulfing" }, right: { const: 0 } },
      { cmp: "<", left: { in: "inside_bar" }, right: { const: 1 } },
      { cmp: "<", left: { in: "doji" }, right: { const: 1 } },
      { cmp: ">", left: { in: "volume" }, right: { in: "low" } },
    ] })]],
    regime: { volatility: "high", volume: "high" },
  }),
];

describe("validateBehaviourSpec", () => {
  test("accepts every example spec", () => {
    for (const example of EVERY_PART) expect(validateBehaviourSpec(example)).toEqual([]);
  });

  test("refuses what the language does not allow", () => {
    const refused: [Partial<BehaviourSpec> | Record<string, unknown>, string][] = [
      [{ market: "SPOT", side: "short", measurement: measurement("SPOT") }, "short exists on Futures only"],
      [{ market: "SPOT", measurement: measurement("SPOT"), factors: [[step({ cmp: ">", left: { in: "funding_last" }, right: { const: 0 } })]] }, "Futures only"],
      [{ factors: [[step({ cmp: ">", left: { in: "hour" } as never, right: { const: 3 } })]] }, "unknown input"],
      [{ factors: [[step({ cmp: ">", left: { in: "return", n: 7 }, right: { const: 0 } })]] }, "candle ladder"],
      [{ horizon: 5 }, "horizon"],
      [{ factors: [[step({ cmp: ">", left: { op: "lag", n: 2, of: { op: "lag", n: 2, of: { op: "lag", n: 2, of: { op: "lag", n: 2, of: { in: "close" } } } } }, right: { const: 0 } })]] }, "nest at most 3"],
      [{ factors: [[step({ cmp: ">", left: { in: "close" }, right: { const: 1 } }, { min: 1, max: 2 })]] }, "first step"],
      [{ factors: [[step({ cmp: ">", left: { in: "close" }, right: { const: 1 } }), step({ cmp: ">", left: { in: "close" }, right: { const: 1 } })]] }, "later step"],
      [{ factors: [spec().factors[0], spec().factors[0], spec().factors[0]] }, "two joined"],
      [{ factors: [spec().factors[0], spec().factors[0]] }, "two registered parents"],
      [{ parents: ["h-000000000000", "h-111111111111"] }, "only a two-factor"],
      [{ scope: { asset: "BTCUSDT" }, factors: [[step({ cmp: ">", left: { op: "rank", of: { in: "close" } }, right: { const: 0.5 } })]] }, "needs a universe"],
      [{ measurement: measurement("SPOT") }, "other market"],
      [{ extra: 1 } as Record<string, unknown>, "takes exactly"],
    ];
    for (const [change, message] of refused) {
      const problems = validateBehaviourSpec({ ...spec(), ...change });
      expect(problems.join(" | "), message).toContain(message);
    }
  });

  test("refuses a measurement block without the 1x isolated cap, or any changed block", () => {
    const block = measurement("USD_M_FUTURES");
    const withoutCap = { ...block, position: { ...block.position, leverage: 2 } };
    expect(validateBehaviourSpec(spec({ measurement: withoutCap as never })).join(" ")).toContain("1x isolated position");
    const { position: _dropped, ...noPosition } = block;
    expect(validateBehaviourSpec(spec({ measurement: noPosition as never })).join(" ")).toContain("1x isolated position");
    const cheaper = { ...block, costs: { ...block.costs, roundTrip: 0.001 } };
    expect(validateBehaviourSpec(spec({ measurement: cheaper })).join(" ")).toContain("differs from the frozen block");
    expect(() => compileBehaviourSpec(spec({ measurement: withoutCap as never }))).toThrow("Invalid BehaviourSpec");
  });
});

describe("behaviourSpecId", () => {
  test("equivalent specs hash the same", () => {
    const a = spec({ factors: [[step({ and: [
      { cmp: "<", left: { in: "return", n: 6 }, right: { const: -0.03 } },
      { cmp: ">", left: { in: "rel_volume", n: 20 }, right: { const: 1.5 } },
    ] })]] });
    const b = spec({ factors: [[step({ and: [
      { cmp: "<", left: { const: 1.5 }, right: { in: "rel_volume", n: 20 } },
      { cmp: ">", left: { const: -0.03 }, right: { in: "return", n: 6 } },
    ] })]] });
    const reordered = Object.fromEntries(Object.entries(a).reverse()) as unknown as BehaviourSpec;
    expect(behaviourSpecId(b)).toBe(behaviourSpecId(a));
    expect(behaviourSpecId(reordered)).toBe(behaviourSpecId(a));
    expect(behaviourSpecId(a)).toMatch(/^h-[0-9a-f]{12}$/);
  });

  test("a combination's factor and parent order does not matter", () => {
    const [one, two] = [EVERY_PART[2].factors[0], spec().factors[0]];
    const first = spec({ factors: [one, two], parents: ["h-aaaaaaaaaaaa", "h-bbbbbbbbbbbb"] });
    const second = spec({ factors: [two, one], parents: ["h-bbbbbbbbbbbb", "h-aaaaaaaaaaaa"] });
    expect(behaviourSpecId(second)).toBe(behaviourSpecId(first));
  });

  test("a different measurement block, horizon or side is a different hypothesis", () => {
    const base = behaviourSpecId(spec());
    expect(behaviourSpecId(spec({ measurement: measurement("USD_M_FUTURES", "sharpe") }))).not.toBe(base);
    expect(behaviourSpecId(spec({ horizon: 12 }))).not.toBe(base);
    expect(behaviourSpecId(spec({ side: "short" }))).not.toBe(base);
  });
});

describe("no lookahead", () => {
  const panel = [walk("AAAUSDT", 900, 1), walk("BBBUSDT", 900, 2), walk("CCCUSDT", 900, 3)];

  /** The panel as it stood when candle `index` closed. */
  const truncated = (index: number): SpecSeries[] =>
    panel.map(({ symbol, candles, funding, openInterest }) => {
      const close = candles[index].closeTime.getTime();
      return {
        symbol,
        candles: candles.slice(0, index + 1),
        funding: funding!.filter(([time]) => time <= close),
        openInterest: openInterest!.filter(([time]) => time <= close),
      };
    });

  test.each(EVERY_PART.map((item, index) => [index, item] as const))("spec %i: removing later data never changes a signal", (_index, item) => {
    const full = behaviourSpecSignals(item, panel);
    const lookback = behaviourSpecLookback(item);
    let checked = 0;
    for (let index = lookback; index < 900; index += 37) {
      const cut = behaviourSpecSignals(item, truncated(index));
      panel.forEach((_, s) => {
        expect(cut[s].includes(index)).toBe(full[s].includes(index));
        expect(cut[s]).toEqual(full[s].filter((signal) => signal <= index));
      });
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
    expect(full.flat().length).toBeGreaterThan(0);
  });

  test("a signal does not depend on where the series starts", () => {
    const item = EVERY_PART[2];
    const late = panel.map(({ candles, ...rest }) => ({ ...rest, candles: candles.slice(150) }));
    const full = behaviourSpecSignals(item, panel);
    const shifted = behaviourSpecSignals(item, late);
    const lookback = behaviourSpecLookback(item);
    panel.forEach((_, s) => {
      const expected = full[s].filter((index) => index >= 150 + lookback - 1).map((index) => index - 150);
      expect(shifted[s]).toEqual(expected);
    });
  });

  test("the compiled Behaviour finds the same events as the panel", () => {
    const item = spec({
      market: "SPOT",
      measurement: measurement("SPOT"),
      factors: [[step({ and: [
        { cmp: ">", left: { in: "body_share" }, right: { const: 0.4 } },
        { cmp: ">", left: { in: "direction" }, right: { const: 0 } },
      ] }), step({ cmp: ">", left: { in: "rel_volume", n: 5 }, right: { const: 1 } }, { min: 1, max: 3 })]],
      regime: { trend: "up" },
    });
    const series = [panel[0]];
    const viaBehaviour = measureBehaviour(compileBehaviourSpec(item), series).map(({ signalTime }) => signalTime);
    const viaPanel = measureBehaviourSpec(item, series).events.map(({ signalTime }) => signalTime);
    expect(viaBehaviour.length).toBeGreaterThan(0);
    expect(viaPanel).toEqual(viaBehaviour);
    expect(() => compileBehaviourSpec(EVERY_PART[1])).toThrow("use measureBehaviourSpec");
  });
});

describe("the 1x isolated cap", () => {
  const always = [[step({ cmp: ">", left: { in: "close" }, right: { const: 0 } })]];

  test("a short is liquidated when the price doubles, losing its margin and costs only", () => {
    const rising = walk("UPUSDT", 120, 4, 0.03, 0.005);
    const result = measureBehaviourSpec(spec({ side: "short", horizon: 24, factors: always }), [rising]);
    const cost = DOUBLE_ROUND_TRIP.USD_M_FUTURES;
    expect(result.events.some(({ liquidated }) => liquidated)).toBe(true);
    for (const event of result.events) {
      if (event.liquidated) expect(event.net).toBeCloseTo(-1 - cost, 12);
      expect(event.net).toBeGreaterThanOrEqual(-1 - cost);
    }
  });

  test("a loss never passes the cap, on Spot or Futures, long or short", () => {
    const wild = [walk("XUSDT", 400, 5, 0, 0.45), walk("YUSDT", 400, 6, -0.05, 0.3), walk("ZUSDT", 400, 7, 0.05, 0.3)];
    for (const [market, side] of [["SPOT", "long"], ["USD_M_FUTURES", "long"], ["USD_M_FUTURES", "short"]] as const) {
      const result = measureBehaviourSpec(spec({ market, side, horizon: 24, factors: always, measurement: measurement(market) }), wild);
      const cost = DOUBLE_ROUND_TRIP[market];
      expect(result.events.length).toBeGreaterThan(10);
      for (const event of result.events) expect(event.net).toBeGreaterThanOrEqual(-1 - cost - 1e-12);
      for (const day of result.days) expect(day.x).toBeGreaterThanOrEqual(-1 - cost - 1e-12);
    }
  });

  test("each day's relative return and excess follow from its events and the baseline", () => {
    const result = measureBehaviourSpec(spec(), [walk("AUSDT", 600, 8), walk("BUSDT", 600, 9)]);
    expect(result.days.length).toBeGreaterThan(0);
    for (const day of result.days) {
      expect(day.z).toBeCloseTo((1 + day.x) / Math.max(1 + day.y, 0.05) - 1, 12);
      expect(day.d).toBeCloseTo(day.x - day.y, 12);
      expect(day.z).toBeGreaterThanOrEqual(-relativeLossBound(measurement("USD_M_FUTURES")) - 1e-12);
    }
    expect(result.id).toBe(behaviourSpecId(spec()));
  });
});
