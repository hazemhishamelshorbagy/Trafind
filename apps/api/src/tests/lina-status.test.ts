/**
 * What: Tests what Lina's room is told.
 * Why: It must repeat her fixed rules and the committed report, and say when the exposure
 * tables are not set up rather than failing.
 */
import { describe, expect, test } from "vitest";
import { loadLinaStatus } from "../services/lina-status.js";

const counts = async () => ({
  miraSnapshots: { rows: 3, latest: new Date("2026-12-12T10:00:00Z") },
  sentMessages: { rows: 0, latest: null },
  apiReads: { rows: 9, latest: new Date("2026-12-12T11:00:00Z") },
});

describe("loadLinaStatus", () => {
  test("reports the rules, the committed trial count and H1", async () => {
    const status = await loadLinaStatus(counts);
    expect(status.rules).toMatchObject({ campaignAlpha: 0.05, rounds: 4, lifetimeAlphaPerMarket: 0.1, screenLevel: 0.2 });
    expect(status.h1).toEqual({ start: "2018-01-01", end: "2020-09-14", clean: true });
    expect(status.trials.counted).toBe(238);
    expect(status.campaigns.map(({ id }) => id)).toContain("c-futures-1");
    expect(status.exposure?.miraSnapshots).toEqual({ rows: 3, latest: "2026-12-12T10:00:00.000Z" });
  });

  test("says the exposure tables are missing instead of failing", async () => {
    const status = await loadLinaStatus(async () => {
      throw new Error('relation "mira_snapshots" does not exist');
    });
    expect(status.exposure).toBeNull();
  });
});
