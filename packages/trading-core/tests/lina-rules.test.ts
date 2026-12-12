/**
 * What: Tests Lina's rules (v1 kept for the record, v2 in force) and the campaign file check.
 * Why: The error budget is only real if no campaign can change its numbers or overdraw its market.
 */
import { describe, expect, test } from "vitest";
import {
  LINA_RULES,
  LINA_RULES_V1,
  LINA_RULES_V2,
  LINA_RULES_V3,
  lifetimeAlphaSpent,
  maxStatisticBound,
  roundAlphaShare,
  validateCampaign,
  type CampaignFile,
} from "../src/index.js";

const spot1: CampaignFile = {
  id: "c-spot-1",
  market: "SPOT",
  rulesVersion: "lina-rules-v3",
  alpha: 0.05,
  rounds: 4,
  screenLevel: 0.2,
  batchLevel: LINA_RULES_V3.screen.batchLevel,
  batches: 8,
  maxBatchSize: 12,
  limits: { trials: 96, executions: 120, runtimeMinutes: 600, dataRequests: 0 },
  approvedOn: "2026-12-12",
};

describe("rules v2", () => {
  test("is v1 with a clipped Leg 1 and a calibrated batch level", () => {
    expect(LINA_RULES_V2.version).toBe("lina-rules-v2");
    expect(LINA_RULES_V2.leg1).toEqual({ betting: "half-kelly-clipped-v1", clipSpreads: 3, seedWeight: 20 });
    expect(LINA_RULES_V2.screen.batchLevel).toBeLessThanOrEqual(LINA_RULES_V2.screen.level / LINA_RULES_V2.screen.batches);
    const { version: _v2, leg1: _leg1, screen: { batchLevel: _level, ...screen }, ...rest } = LINA_RULES_V2;
    const { version: _v1, screen: screenV1, ...restV1 } = LINA_RULES_V1;
    expect(rest).toEqual(restV1);
    expect(screen).toEqual(screenV1);
    expect(Object.isFrozen(LINA_RULES_V2.leg1)).toBe(true);
    expect(Object.isFrozen(LINA_RULES_V2.screen)).toBe(true);
  });

  test("a campaign must use the calibrated batch level", () => {
    expect(validateCampaign({ ...spot1, batchLevel: 0.015 }, []).join()).toContain("batchLevel");
    expect(validateCampaign({ ...spot1, rulesVersion: "lina-rules-v2" }, []).join()).toContain("rulesVersion");
  });
});

describe("rules v3", () => {
  test("is v2 with only the batch level lowered to 0.0125, frozen, and in force", () => {
    expect(LINA_RULES).toBe(LINA_RULES_V3);
    expect(LINA_RULES_V3.version).toBe("lina-rules-v3");
    expect(LINA_RULES_V3.screen.batchLevel).toBe(0.0125);
    expect(LINA_RULES_V2.screen.batchLevel).toBe(0.015);
    const { version: _v3, screen: { batchLevel: _l3, ...screen3 }, ...rest3 } = LINA_RULES_V3;
    const { version: _v2, screen: { batchLevel: _l2, ...screen2 }, ...rest2 } = LINA_RULES_V2;
    expect(rest3).toEqual(rest2);
    expect(screen3).toEqual(screen2);
    expect(Object.isFrozen(LINA_RULES_V3)).toBe(true);
    expect(Object.isFrozen(LINA_RULES_V3.screen)).toBe(true);
  });
});

describe("rules v1", () => {
  test("holds the approved numbers", () => {
    expect(LINA_RULES_V1.alpha).toEqual({ campaign: 0.05, rounds: 4, lifetimePerMarket: 0.1 });
    expect(LINA_RULES_V1.screen.level).toBe(0.2);
    expect(LINA_RULES_V1.screen.batches).toBe(8);
    expect(LINA_RULES_V1.directions.closeAfterHypotheses).toBe(24);
    expect(LINA_RULES_V1.directions.closeAfterBatchesWithoutLead).toBe(2);
    expect(LINA_RULES_V1.confirmation.embargoDays).toBe(20);
    expect(LINA_RULES_V1.holdouts.map((holdout) => holdout.start)).toEqual(["2018-01-01", "2026-12-11", "2027-06-15"]);
    expect(LINA_RULES_V1.holdouts[0].end).toBe("2020-09-14");
  });

  test("cannot be changed at run time", () => {
    expect(Object.isFrozen(LINA_RULES_V1)).toBe(true);
    expect(Object.isFrozen(LINA_RULES_V1.alpha)).toBe(true);
    expect(() => {
      (LINA_RULES_V1.alpha as { campaign: number }).campaign = 0.5;
    }).toThrow();
  });

  test("each round spends a quarter of the campaign's alpha", () => {
    expect(roundAlphaShare(spot1)).toBeCloseTo(0.0125, 12);
  });
});

describe("validateCampaign", () => {
  test("accepts a campaign that uses the rules unchanged", () => {
    expect(validateCampaign(spot1, [])).toEqual([]);
  });

  test("refuses any change to the fixed numbers", () => {
    const errors = validateCampaign({ ...spot1, alpha: 0.1, rounds: 2, screenLevel: 0.3, batches: 20 }, []);
    expect(errors).toHaveLength(4);
  });

  test("refuses another rules version, a bad id, bad limits and a missing approval date", () => {
    const errors = validateCampaign(
      {
        ...spot1,
        id: "spot-one",
        rulesVersion: "lina-rules-v0",
        limits: { trials: -1, executions: 1.5, runtimeMinutes: 0, dataRequests: 0 },
        approvedOn: "soon",
      },
      [],
    );
    expect(errors).toHaveLength(5);
  });

  test("allows two campaigns per market and refuses the third", () => {
    const earlier = [{ id: "c-spot-1", market: "SPOT" as const, alpha: 0.05 }];
    expect(validateCampaign({ ...spot1, id: "c-spot-2" }, earlier)).toEqual([]);
    const both = [...earlier, { id: "c-spot-2", market: "SPOT" as const, alpha: 0.05 }];
    expect(validateCampaign({ ...spot1, id: "c-spot-3" }, both)).toEqual([
      "SPOT has 0.0000 lifetime alpha left; this campaign needs 0.05",
    ]);
  });

  test("keeps the two markets' lifetime caps apart", () => {
    const spotSpent = [
      { id: "c-spot-1", market: "SPOT" as const, alpha: 0.05 },
      { id: "c-spot-2", market: "SPOT" as const, alpha: 0.05 },
    ];
    expect(lifetimeAlphaSpent("FUTURES", spotSpent)).toBe(0);
    expect(validateCampaign({ ...spot1, id: "c-futures-1", market: "FUTURES" }, spotSpent)).toEqual([]);
  });

  test("refuses a campaign id that already exists", () => {
    expect(validateCampaign(spot1, [{ id: "c-spot-1", market: "SPOT", alpha: 0.05 }])).toContain(
      "campaign c-spot-1 already exists",
    );
  });
});

describe("maxStatisticBound", () => {
  test("is sqrt(2 ln N) and grows with N", () => {
    expect(maxStatisticBound(1)).toBe(0);
    expect(maxStatisticBound(69)).toBeCloseTo(2.91, 2);
    expect(maxStatisticBound(690)).toBeGreaterThan(maxStatisticBound(69));
    expect(() => maxStatisticBound(0)).toThrow();
  });

  test("is at least the expected best of N independent normal statistics", async () => {
    const { expectedMaxSharpe } = await import("../src/index.js");
    for (const trials of [2, 10, 69, 1000]) {
      expect(maxStatisticBound(trials)).toBeGreaterThanOrEqual(expectedMaxSharpe(trials, 1));
    }
  });
});
