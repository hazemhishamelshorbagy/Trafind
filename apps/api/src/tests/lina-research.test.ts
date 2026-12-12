/**
 * What: Tests what the office is told about Lina's research, from small committed-looking files.
 * Why: The rooms may only state stored facts: budgets from the journal and the user's limits,
 * leads as candidates, rounds waiting for their slice, and audits only when approved.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { directionLabel, loadLinaResearch, WORKER_FOLDERS } from "../services/lina-research.js";

function folders() {
  const root = mkdtempSync(join(tmpdir(), "lina-research-"));
  const f = { campaigns: join(root, "c"), journals: join(root, "j"), rounds: join(root, "r"), holdouts: join(root, "h") };
  for (const dir of Object.values(f)) mkdirSync(dir);
  writeFileSync(join(f.campaigns, "c-futures-1.json"), JSON.stringify({ id: "c-futures-1", market: "FUTURES", alpha: 0.05, rounds: 4, batches: 8, approvedOn: "2026-12-13", limits: { trials: 12, executions: 12, runtimeMinutes: 60 } }));
  writeFileSync(join(f.campaigns, "c-futures-1-smoke.json"), "{}");
  writeFileSync(join(f.campaigns, "c-futures-1-limits.json"), JSON.stringify({ raises: [{ trials: 96, executions: 96, runtimeMinutes: 480, approvedOn: "2026-12-13" }] }));
  const lines = [
    { key: "reg:h-1", type: "REG", data: {} },
    { key: "run:h-1:1", type: "RUN_STARTED", data: {} },
    { key: "fin:h-1:1", type: "RUN_FINISHED", data: { minutes: 0.5 } },
    { key: "reg:h-2", type: "REG", data: {} },
    { key: "run:h-2:1", type: "RUN_STARTED", data: {} },
    { key: "fin:h-2:1", type: "RUN_FINISHED", data: { minutes: 0.25 } },
    { key: "batch:b1", type: "BATCH", data: { batch: "b1", hypotheses: [
      { id: "h-1", name: "drop", direction: "USD_M_FUTURES/1h/price/universe", state: "LEAD", eventDays: 300, meanExcess: 0.01, p: 0.001 },
      { id: "h-2", name: "volume", direction: "USD_M_FUTURES/1h/volume/universe", state: "REJECTED", eventDays: 300, meanExcess: -0.001, p: 0.9 },
    ] } },
    { key: "close:USD_M_FUTURES/1h/volume/universe:b1", type: "CLOSE", data: { direction: "USD_M_FUTURES/1h/volume/universe", closedOn: "2026-12-13" } },
  ];
  writeFileSync(join(f.journals, "lina-c-futures-1.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  writeFileSync(join(f.rounds, "c-futures-1-r1.json"), JSON.stringify({ id: "c-futures-1-r1", campaign: "c-futures-1", round: 1, holdout: "H3", slice: 0, approvedOn: "2026-12-13", members: [{ id: "h-1", name: "drop" }] }));
  writeFileSync(join(f.holdouts, "H2-evidence-2026-12-12.json"), JSON.stringify({ through: "2026-12-12", exposures: [1, 2], hash: "abc" }));
  writeFileSync(join(f.holdouts, "H2-approval.json"), JSON.stringify({ evidenceHash: "abc", approvedOn: "2026-12-13" }));
  return f;
}

describe("loadLinaResearch", () => {
  test("reports budgets, directions, leads, rounds and audits from stored files", async () => {
    const research = await loadLinaResearch(folders(), async () => false);
    const [campaign] = research.campaigns;
    expect(campaign.budget).toMatchObject({ trials: { used: 2, limit: 96 }, executions: { used: 2, limit: 96 }, runtimeMinutes: { used: 0.75, limit: 480 }, overdrawn: false });
    expect(campaign.batches).toMatchObject({ used: 1, of: 8 });
    expect(campaign.leads.map(({ id }) => id)).toEqual(["h-1"]);
    expect(campaign.directions.find(({ direction }) => direction.includes("volume"))?.closedOn).toBe("2026-12-13");
    expect(research.rounds[0]).toMatchObject({ id: "c-futures-1-r1", share: 0.0125, label: "PROSPECTIVE", state: "WAITING_FOR_SLICE" });
    expect(research.alpha.FUTURES).toEqual({ campaigns: 0.05, rounds: 0.0125 });
    expect(research.holdoutAudits.find(({ holdout }) => holdout === "H2")).toMatchObject({ auditedThrough: "2026-12-12", exposures: 2, approvedOn: "2026-12-13" });
    expect(research.holdoutAudits.find(({ holdout }) => holdout === "H3")).toMatchObject({ auditedThrough: null, approvedOn: null });
  });

  test("reads the committed folders and labels directions for people", async () => {
    const research = await loadLinaResearch(WORKER_FOLDERS, async () => null);
    expect(research.campaigns.find(({ id }) => id === "c-futures-1")?.budget.trials.used).toBeGreaterThan(0);
    expect(directionLabel("USD_M_FUTURES/1h/indicator+price/universe")).toBe("Futures, 1h, indicator and price, all coins");
  });
});
