/**
 * What: Tests Lina's journal and result files on disk, in a temporary folder.
 * Why: The rules are tested in trading-core on memory; here the same rules must hold on a real
 * file: fsync'd lines, a torn tail cut and quarantined, a held lock refused, a stale fence refused,
 * and the crash-table path end to end.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  checkInvariants,
  Crash,
  Journal,
  JournalRefused,
  LinaRecorder,
  MemoryLedger,
  type Faults,
} from "@trafind/trading-core";
import { FileJournalStorage, FileResultStore } from "../lina-journal-file.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lina-journal-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const once = (point: string): Faults => {
  let left = 1;
  const fire = (p: string) => p === point && left-- > 0;
  return {
    hit(p) {
      if (fire(p)) throw new Crash(p);
    },
    tear: fire,
  };
};

describe("file journal", () => {
  test("appends chained, fsync'd lines and refuses a repeated key and a stale fence", () => {
    const journal = new Journal(new FileJournalStorage(join(dir, "lina.jsonl")));
    journal.append({ key: "fence:2", type: "FENCE", data: {} }, 2);
    journal.append({ key: "reg:h-1", type: "REG", data: { attempt: "att:h-1:1" } }, 2);
    expect(() => journal.append({ key: "reg:h-1", type: "REG", data: {} }, 2)).toThrow(JournalRefused);
    expect(() => journal.append({ key: "reg:h-2", type: "REG", data: {} }, 1)).toThrow(JournalRefused);
    const text = readFileSync(join(dir, "lina.jsonl"), "utf8");
    expect(text.split("\n").filter(Boolean)).toHaveLength(2);
    expect(journal.lines()[1].prev).toBe(journal.lines()[0].hash);
  });

  test("a torn tail is cut and its bytes quarantined under their hash", () => {
    const path = join(dir, "lina.jsonl");
    const storage = new FileJournalStorage(path);
    expect(() => new Journal(storage, once("write:REG")).append({ key: "reg:h-1", type: "REG", data: {} }, 1)).toThrow(Crash);
    const journal = new Journal(storage);
    expect(journal.tail()).not.toBe("");
    expect(() => journal.append({ key: "fence:1", type: "FENCE", data: {} }, 1)).toThrow("torn");
    const hash = journal.quarantineTail(1);
    expect(existsSync(join(dir, "quarantine", `${hash}.bytes`))).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("");
    journal.append({ key: "fence:1", type: "FENCE", data: {} }, 1);
  });

  test("a held lock is waited for and then refused; a stale one is taken", () => {
    const path = join(dir, "lina.jsonl");
    const storage = new FileJournalStorage(path);
    writeFileSync(`${path}.lock`, "999");
    expect(() => storage.locked(() => 1)).toThrow("is held");
    const old = new Date(Date.now() - 10 * 60_000);
    utimesSync(`${path}.lock`, old, old);
    expect(storage.locked(() => 2)).toBe(2);
    expect(existsSync(`${path}.lock`)).toBe(false);
  }, 20_000);

  test("result files are written whole and read back", () => {
    const results = new FileResultStore(join(dir, "results"));
    results.write("h-abc", 1, '{"events":3}');
    expect(results.read("h-abc", 1)).toBe('{"events":3}');
    expect(results.read("h-abc", 2)).toBeUndefined();
    expect(readdirSync(join(dir, "results")).some((name) => name.endsWith(".tmp"))).toBe(false);
    expect(() => results.write("../x", 1, "")).toThrow("not a hypothesis id");
  });

  test("a crash after the result file, on disk, finishes the run once on restart", async () => {
    const storage = new FileJournalStorage(join(dir, "lina.jsonl"));
    const results = new FileResultStore(join(dir, "results"));
    const faults = once("after-result");
    const ledger = new MemoryLedger("c-spot-1", { trials: 10, executions: 10, runtime: 100 }, faults);
    const first = new LinaRecorder({ journal: new Journal(storage, faults), ledger, results, faults }, "w1");
    await first.start(0);
    await first.register("h-1", {});
    await expect(first.run("h-1", () => ({ content: "events", minutes: 1 }))).rejects.toThrow(Crash);
    const second = new LinaRecorder({ journal: new Journal(storage), ledger, results }, "w2");
    await second.start(61_000);
    const journal = new Journal(storage);
    expect(journal.lines().filter(({ key }) => key.startsWith("fin:h-1:"))).toHaveLength(1);
    expect(checkInvariants(journal.lines(), ledger.state)).toEqual([]);
  });
});
