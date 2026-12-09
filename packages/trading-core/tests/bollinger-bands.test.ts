import { describe, expect, test } from "vitest";
import { calculateBollingerBands } from "../src/indicators/bollinger-bands.js";

const closes = [
  100, 102, 101, 103, 105,
  104, 106, 108, 107, 109,
  110, 108, 111, 112, 110,
  113, 115, 114, 116, 118, 120,
];

function populationStdDev(values: number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

describe("calculateBollingerBands", () => {
  test("returns one band per full 20-candle window", () => {
    expect(calculateBollingerBands(closes)).toHaveLength(2);
  });

  test("middle band is the window SMA and bands sit 2 population std devs away", () => {
    const [first, second] = calculateBollingerBands(closes);

    expect(first.middle).toBeCloseTo(2172 / 20, 10);
    expect(second.middle).toBeCloseTo(2192 / 20, 10);

    const firstStd = populationStdDev(closes.slice(0, 20));
    expect(first.upper).toBeCloseTo(first.middle + 2 * firstStd, 10);
    expect(first.lower).toBeCloseTo(first.middle - 2 * firstStd, 10);
  });

  test("bands collapse onto a flat price", () => {
    const [band] = calculateBollingerBands(Array(20).fill(50));
    expect(band).toEqual({ upper: 50, middle: 50, lower: 50 });
  });

  test("rejects too little data and non-positive prices", () => {
    expect(() => calculateBollingerBands(closes.slice(0, 19))).toThrow();
    expect(() => calculateBollingerBands([...closes.slice(0, 19), 0])).toThrow();
  });
});
