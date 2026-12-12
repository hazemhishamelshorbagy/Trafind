/**
 * What: Tests the Lina part of research:audit on journals in a temporary folder.
 * Why: The audit must pass a healthy campaign, name every broken invariant, a torn tail and a
 * dropped index, and read no database while there is no journal.
 */
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { Journal, LinaRecorder, MemoryLedger, MemoryResultStore } from "@trafind/trading-core";
import { auditLina, linaJournals } from "../lina-audit.js";
import { FileJournalStorage, linaJournalPath } from "../lina-journal-file.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lina-audit-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function campaign(id: string) {
  const ledger = new MemoryLedger(id, { trials: 10, executions: 10, runtime: 100 });
  const journal = new Journal(new FileJournalStorage(linaJournalPath(id, dir)));
  const recorder = new LinaRecorder({ journal, ledger, results: new MemoryResultStore() }, "w1");
  await recorder.start(0);
  await recorder.register("h-1", {});
  await recorder.run("h-1", () => ({ content: "x", minutes: 1 }));
  return ledger;
}

describe("Lina audit", () => {
  test("reads nothing while there is no journal", async () => {
    let asked = false;
    const sources = { readLedger: async () => { asked = true; throw new Error("no"); }, activeIndexExists: async () => { asked = true; return false; } };
    expect(await auditLina(dir, sources)).toEqual([]);
    expect(asked).toBe(false);
  });

  test("passes healthy campaigns, one journal each", async () => {
    const spot = await campaign("c-spot-1");
    const futures = await campaign("c-futures-1");
    expect(linaJournals(dir).map(({ campaign: c }) => c)).toEqual(["c-futures-1", "c-spot-1"]);
    const ledgers: Record<string, MemoryLedger> = { "c-spot-1": spot, "c-futures-1": futures };
    expect(await auditLina(dir, { readLedger: async (c) => ledgers[c].state, activeIndexExists: async () => true })).toEqual([]);
  });

  test("names a broken invariant, a torn tail, a dropped index and a missing ledger", async () => {
    const ledger = await campaign("c-spot-1");
    ledger.state.reservations["res:att:h-1:1:trial"].settled = 0;
    appendFileSync(linaJournalPath("c-spot-1", dir), '{"seq":');
    await campaign("c-futures-1");
    const problems = await auditLina(dir, {
      readLedger: async (c) => {
        if (c === "c-futures-1") throw new Error("no such campaign");
        return ledger.state;
      },
      activeIndexExists: async () => false,
    });
    expect(problems.join("\n")).toContain("lina_reservations_one_active is missing");
    expect(problems.join("\n")).toContain("c-spot-1: the journal ends in a torn line");
    expect(problems.join("\n")).toContain("c-spot-1: reg:h-1: 0 settled trial charges");
    expect(problems.join("\n")).toContain("c-futures-1: cannot read its ledger");
  });

  test("refuses a campaign id that is not a plain name", () => {
    expect(() => linaJournalPath("../x", dir)).toThrow("not a campaign id");
  });
});
