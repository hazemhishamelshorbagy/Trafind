/**
 * What: Tests Lina's confirmation statistics, alpha ledger and calibration simulator (C1b).
 * Why: Revision 5 lists what C1b must prove: λ_t unchanged by future outcomes; Leg 1 valid on
 * adversarial nulls; the ledger refuses any share beyond 0.05 per campaign and 0.10 per market;
 * DSR* only removes confirmations.
 */
import { describe, expect, test } from "vitest";
import {
  batchLeadLevel,
  bettingFractions,
  clip,
  clipWidth,
  leg1Clipped,
  clopperPearson,
  decideRound,
  deflatedSharpeStar,
  eProcess,
  judgeCalibration,
  ksUniform,
  leadGuards,
  leg1,
  leg2,
  relativeLossBound,
  roundShare,
  runCalibration,
  screenBatch,
  seedBettingRule,
  seededRandom,
  sharpeEvidence,
  simulateCampaign,
  spendRound,
  streamCount,
  type AlphaSpend,
  type RoundMember,
} from "../src/index.js";

const DAY = 86_400_000;
const B = 1.08;
const days = (values: readonly number[]) =>
  values.map((value, k) => ({ day: new Date(Date.parse("2027-01-01T00:00:00Z") + k * DAY).toISOString().slice(0, 10), value }));

function gauss(random: () => number) {
  return () => Math.sqrt(-2 * Math.log(Math.max(random(), 1e-300))) * Math.cos(2 * Math.PI * random());
}

describe("Leg 1", () => {
  const rule = seedBettingRule([0.02, -0.01, 0.03, 0.01, 0.015]);

  test("λ_t never depends on outcomes at or after t, and stays in [0, 1/(2b)]", () => {
    const random = seededRandom(3);
    const z = Array.from({ length: 200 }, () => (random() - 0.45) * 0.2);
    const base = bettingFractions(z, rule, B);
    for (let t = 0; t < z.length; t += 13) {
      const future = z.slice(t).sort(() => random() - 0.5).map((value) => value * (random() < 0.5 ? -3 : 2));
      const changed = bettingFractions([...z.slice(0, t), ...future], rule, B);
      expect(changed.slice(0, t + 1)).toEqual(base.slice(0, t + 1));
    }
    for (const fraction of base) {
      expect(fraction).toBeGreaterThanOrEqual(0);
      expect(fraction).toBeLessThanOrEqual(1 / (2 * B));
    }
  });

  test("refuses a value below the loss bound", () => {
    expect(() => eProcess([0.01, -1.2], rule, B)).toThrow("below the loss bound");
    expect(relativeLossBound({ costs: { name: "", roundTrip: 0.004 }, denominatorFloor: 0.05 })).toBeCloseTo(1.08, 12);
  });

  test("streams keep a day's events closed before the next day of the stream", () => {
    expect(streamCount(1, DAY)).toBe(1);
    expect(streamCount(2, DAY)).toBe(2);
    expect(streamCount(1, 3_600_000)).toBe(1);
    expect(streamCount(24, 3_600_000)).toBe(2);
    expect(streamCount(6, 4 * 3_600_000)).toBe(2);
    // Brute force on hourly candles: the last exit of day D is before the first entry of D + H.
    for (const horizon of [1, 2, 3, 6, 12, 24]) {
      const hour = 3_600_000;
      const H = streamCount(horizon, hour);
      const lastExit = (DAY - hour) + (1 + horizon) * hour;
      expect(lastExit).toBeLessThanOrEqual(H * DAY + hour);
      if (H > 1) expect(lastExit).toBeGreaterThan((H - 1) * DAY + hour);
    }
  });

  test("valid on adversarial nulls: rejects at most α of the time", () => {
    // Conditional mean zero, but the scale jumps after gains and the seed bets as if there were
    // an edge, which is what selection in discovery does.
    const seeded = seedBettingRule(Array.from({ length: 100 }, (_, k) => (k % 2 ? 0.06 : -0.02)));
    let rejected = 0;
    const runs = 2_000;
    for (let run = 0; run < runs; run++) {
      const random = seededRandom(1000 + run);
      const z: number[] = [];
      let scale = 0.02;
      for (let t = 0; t < 160; t++) {
        const heavy = random() < 0.05 ? 20 : 1;
        const value = (random() < 0.5 ? 1 : -1) * Math.min(scale * heavy, 1);
        z.push(value);
        scale = value > 0 ? Math.min(0.5, scale * 1.5) : 0.02;
      }
      if (leg1(days(z), seeded, B, run % 2 ? 3 : 1).p <= 0.05) rejected++;
    }
    expect(clopperPearson(rejected, runs).low).toBeLessThanOrEqual(0.05);
    expect(rejected / runs).toBeLessThanOrEqual(0.06);
  });

  test("its wealth grows on a strong edge within the cap", () => {
    const random = seededRandom(5);
    const z = Array.from({ length: 400 }, () => (random() < 0.7 ? 0.5 : -0.5));
    expect(leg1(days(z), seedBettingRule(z.slice(0, 50)), B, 1).p).toBeLessThan(0.001);
  });

  test("v2 clips z to ±3 discovery spreads, so its bets can be large enough to matter", () => {
    const random = seededRandom(21);
    const g = gauss(random);
    const discovery = Array.from({ length: 300 }, () => 0.004 + 0.01 * g());
    expect(clipWidth(discovery, 3)).toBeCloseTo(0.03, 2);
    expect(clip(-0.5, 0.03)).toBe(-0.03);
    let unclipped = 0;
    let clipped = 0;
    for (let run = 0; run < 100; run++) {
      const z = Array.from({ length: 160 }, () => 0.004 + 0.01 * g());
      if (leg1(days(z), seedBettingRule(discovery), B, 1).p <= 0.0025) unclipped++;
      if (leg1Clipped(days(z), discovery, 1, { clipSpreads: 3, seedWeight: 20 }).p <= 0.0025) clipped++;
    }
    expect(unclipped).toBe(0);
    expect(clipped).toBeGreaterThan(50);
  });

  test("v2 is valid on adversarial nulls too", () => {
    let rejected = 0;
    const runs = 1_000;
    for (let run = 0; run < runs; run++) {
      const random = seededRandom(5000 + run);
      const discovery = Array.from({ length: 100 }, (_, k) => (k % 2 ? 0.03 : -0.01));
      const z: number[] = [];
      let scale = 0.01;
      for (let t = 0; t < 160; t++) {
        const value = (random() < 0.5 ? 1 : -1) * scale;
        z.push(value);
        scale = value > 0 ? Math.min(0.2, scale * 1.5) : 0.01;
      }
      if (leg1Clipped(days(z), discovery, 1, { clipSpreads: 3, seedWeight: 20 }).p <= 0.05) rejected++;
    }
    expect(clopperPearson(rejected, runs).low).toBeLessThanOrEqual(0.05);
  });

  test("refuses days out of order", () => {
    expect(() => leg1([{ day: "2027-01-02", value: 0 }, { day: "2027-01-01", value: 0 }], rule, B, 1)).toThrow("time order");
  });
});

describe("Leg 2", () => {
  test("finds a clear positive mean and gives roughly uniform p-values on null data", () => {
    const g = gauss(seededRandom(9));
    expect(leg2(Array.from({ length: 300 }, () => 0.003 + 0.01 * g()), 20, 2_000, 1)).toBeLessThan(0.01);
    const nulls = Array.from({ length: 300 }, (_, run) => leg2(Array.from({ length: 200 }, () => 0.01 * g()), 20, 500, run));
    expect(ksUniform(nulls).p).toBeGreaterThan(0.001);
  });
});

describe("decideRound", () => {
  test("DSR* and the other conditions only remove confirmations", () => {
    const random = seededRandom(11);
    for (let round = 0; round < 200; round++) {
      const members: RoundMember[] = Array.from({ length: 1 + Math.floor(random() * 8) }, (_, k) => ({
        id: `m${k}`,
        leg1: random() ** 4,
        leg2: random() ** 4,
        meanNet: random() - 0.2,
        sharpe: random() < 0.5 ? { sharpe: random() * 0.6, eventDays: Math.floor(20 + random() * 200), skewness: 0, kurtosis: 3 } : undefined,
        versusParent: random() < 0.3 ? { leg1: random() ** 3, leg2: random() ** 3 } : undefined,
      }));
      const plain = decideRound(members, 0.0125);
      const filtered = decideRound(members, 0.0125, { trials: 69 });
      filtered.forEach((decision, k) => {
        if (decision.confirmed) expect(plain[k].confirmed).toBe(true);
      });
      const bothLegs = decideRound(members.map((member) => ({ ...member, leg2: 0 })), 0.0125);
      plain.forEach((decision, k) => {
        if (decision.confirmed) expect(bothLegs[k].holm).toBe(true);
      });
    }
  });

  test("a combination must beat its parent too", () => {
    const [decision] = decideRound([{ id: "c", leg1: 0.0001, leg2: 0.0001, meanNet: 0.01, versusParent: { leg1: 0.5, leg2: 0.0001 } }], 0.0125);
    expect(decision.confirmed).toBe(false);
    expect(decision.reasons).toContain("does not beat its better parent");
  });
});

describe("DSR*", () => {
  test("is not applied below 40 event-days and falls as N grows", () => {
    expect(deflatedSharpeStar({ sharpe: 1, eventDays: 39, skewness: 0, kurtosis: 3 }, 69)).toBeUndefined();
    const evidence = { sharpe: 0.4, eventDays: 160, skewness: 0, kurtosis: 3 };
    const at69 = deflatedSharpeStar(evidence, 69)!;
    expect(deflatedSharpeStar(evidence, 1_000)!).toBeLessThan(at69);
    expect(deflatedSharpeStar(evidence, 1)!).toBeGreaterThan(at69);
    // Z must reach sqrt(2 ln 69) + 1.645, about 4.55, to pass 0.95.
    const z = (s: number) => s * Math.sqrt(159) / Math.sqrt(1 + s * s / 2);
    expect(deflatedSharpeStar({ ...evidence, sharpe: 0.38 }, 69)! < 0.95).toBe(z(0.38) < Math.sqrt(2 * Math.log(69)) + 1.645);
    expect(sharpeEvidence([1, 2, 3, 4]).kurtosis).toBeGreaterThan(0);
  });
});

describe("alpha ledger", () => {
  const request = (campaignId: string, round: number, market: "SPOT" | "FUTURES" = "SPOT") => ({ market, campaignId, round, campaignAlpha: 0.05, rounds: 4 });

  test("gives each round 0.0125 once, and refuses any share beyond 0.05 per campaign or 0.10 per market", () => {
    let ledger: AlphaSpend[] = [];
    for (let round = 1; round <= 4; round++) ledger = spendRound(ledger, request("c1", round));
    expect(ledger.reduce((sum, { share }) => sum + share, 0)).toBeCloseTo(0.05, 12);
    expect(() => spendRound(ledger, request("c1", 2))).toThrow("already spent its share");
    expect(() => spendRound(ledger, request("c1", 5))).toThrow("round must be 1 to 4");
    for (let round = 1; round <= 4; round++) ledger = spendRound(ledger, request("c2", round));
    expect(() => spendRound(ledger, request("c3", 1))).toThrow("lifetime");
    expect(spendRound(ledger, request("f1", 1, "FUTURES")).at(-1)!.share).toBeCloseTo(0.0125, 12);
    expect(() => spendRound(ledger, request("c1", 1, "FUTURES"))).toThrow();
  });

  test("no round runs without its share", () => {
    expect(roundShare([], { ...request("c1", 1), campaignAlpha: 0.1 })).toHaveProperty("refused");
    expect(roundShare([], { ...request("c1", 1), rounds: 2 })).toHaveProperty("refused");
    expect(roundShare([], request("c1", 1))).toEqual({ share: 0.0125 });
  });
});

describe("screen and guards", () => {
  test("Holm at S / K across the batch, failed trials at p = 1", () => {
    expect(screenBatch([0.001, undefined, 0.2], 0.025)).toEqual([true, false, false]);
    expect(screenBatch(Array(12).fill(0.002), 0.025).every(Boolean)).toBe(true);
    expect(screenBatch(Array(12).fill(0.0025), 0.025).some(Boolean)).toBe(false);
    // The level at which a batch gives a lead is its smallest Holm-adjusted p among guarded trials.
    expect(batchLeadLevel([0.001, 0.004, 0.5], [false, true, true])).toBeCloseTo(0.008, 12);
    expect(batchLeadLevel([0.001, undefined], [false, false])).toBe(1);
  });

  test("lead guards", () => {
    const d = Array.from({ length: 120 }, (_, k) => (k % 3 ? 0.002 : -0.001));
    expect(leadGuards({ d, blockMeans: [1, 1, 1, 1, 1, 1, -1, -1], minEventDays: 100 })).toEqual([]);
    expect(leadGuards({ d, blockMeans: [1, 1, 1, 1, 1, -1, -1, -1], minEventDays: 100 }).join()).toContain("blocks");
    expect(leadGuards({ d: d.slice(0, 50), blockMeans: Array(8).fill(1), minEventDays: 100 })).toContain("too few event-days");
    const spiky = [...Array(100).fill(-0.001), 1, 1, 1, 1, 1];
    expect(leadGuards({ d: spiky, blockMeans: Array(8).fill(1), minEventDays: 100 })).toContain("not positive without the best five days");
    expect(leadGuards({ d, blockMeans: Array(8).fill(1), neighbourMeans: [0.1, -0.1], minEventDays: 100 })).toContain("a grid neighbour has the other sign");
  });
});

describe("interval and uniformity checks", () => {
  test("Clopper-Pearson and Kolmogorov-Smirnov", () => {
    expect(clopperPearson(0, 1_000).high).toBeCloseTo(0.00368, 4);
    const { low, high } = clopperPearson(50, 1_000);
    expect(low).toBeCloseTo(0.0373, 3);
    expect(high).toBeCloseTo(0.0654, 3);
    const large = clopperPearson(1_507, 3_200);
    expect(large.low).toBeCloseTo(0.4536, 2);
    expect(large.high).toBeCloseTo(0.4883, 2);
    expect(ksUniform(Array.from({ length: 999 }, (_, k) => (k + 0.5) / 999)).p).toBeGreaterThan(0.99);
    expect(ksUniform(Array.from({ length: 500 }, (_, k) => (k / 500) ** 2)).p).toBeLessThan(0.001);
  });
});

describe("calibration simulator", () => {
  const setup = {
    coins: 8, discoveryDays: 240, blocks: 8, batches: 2, batchSize: 6, rounds: 4, embargoDays: 20, sliceDays: 60,
    bootstrapSamples: 2_000, blockDays: 20, minEventDays: 100, minSliceEventDays: 40, batchLevel: 0.025,
    clipSpreads: 3, seedWeight: 20, horizon: 1,
  };

  test("a campaign is repeatable from its seed", () => {
    const one = simulateCampaign({ generator: "factor-garch", market: "FUTURES", seed: 4, setup });
    expect(simulateCampaign({ generator: "factor-garch", market: "FUTURES", seed: 4, setup })).toEqual(one);
  });

  test("planted edges become leads and the pass rules are judged", () => {
    const planted = runCalibration({ generator: "planted", market: "SPOT", campaigns: 6, firstSeed: 1, setup, plantedSharpe: 0.6 });
    expect(planted.plantedLead!.share).toBeGreaterThan(0.5);
    const nulls = runCalibration({ generator: "factor-garch", market: "SPOT", campaigns: 10, firstSeed: 1, setup });
    const verdicts = judgeCalibration([nulls]);
    expect(verdicts.map(({ check }) => check)).toEqual([
      "Leg 1 false confirmation, factor-garch SPOT",
      "Screen null passage, factor-garch SPOT",
    ]);
    expect(nulls.nullLeadLevels).toHaveLength(10);
    const forced = runCalibration({ generator: "adversarial", market: "FUTURES", campaigns: 3, firstSeed: 1, setup });
    expect(forced.adversarialForcedLeg1).toBeDefined();
  });
});
