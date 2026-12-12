/**
 * What: Tests Lina's database ledger offline: the mapping between ledger state and rows, the
 * repository's change rules, and the recorder's crash sequences over an in-memory copy of the
 * repository that keeps the database's rules (fence, all or nothing, unique keys, final states).
 * Why: The memory ledger and the database ledger must behave the same; the real database is
 * checked by the manual script test-lina-ledger-db.ts on a throwaway database.
 */
import { describe, expect, test } from "vitest";
import {
  checkInvariants,
  Crash,
  Journal,
  LinaRecorder,
  MemoryJournalStorage,
  MemoryResultStore,
  seededRandom,
  StaleFence,
  type Faults,
} from "@trafind/trading-core";
import { LinaFenceError, linaLedgerChanges, type LinaLedgerSnapshot } from "@trafind/database";
import { DatabaseLedger, snapshotToState, stateToSnapshot, type LinaLedgerRepository } from "../lina-ledger-db.js";

/** The repository in memory, with the database's rules and a crash point before each commit. */
function memoryRepository(faults: Faults = { hit() {}, tear: () => false }): LinaLedgerRepository & { rows: () => LinaLedgerSnapshot } {
  let stored: LinaLedgerSnapshot | undefined;
  const copy = (snapshot: LinaLedgerSnapshot): LinaLedgerSnapshot => structuredClone(snapshot);
  return {
    rows: () => copy(stored!),
    async createLinaLedger(ledger, leaseName) {
      stored ??= {
        ledger: { ...ledger, overdrawn: false, mirrorLastSeq: 0, mirrorLastHash: "", mirrorRegistered: [] },
        lease: { name: leaseName, holder: "", fence: 0, heartbeatAt: new Date(0), expiresAt: new Date(0) },
        attempts: [],
        reservations: [],
      };
    },
    async takeLinaLease(_name, holder, now, ttlMs) {
      const { lease } = stored!;
      if (!(lease.expiresAt <= now || lease.holder === holder || lease.holder === "")) return undefined;
      stored!.lease = { ...lease, holder, fence: lease.fence + 1, heartbeatAt: now, expiresAt: new Date(now.getTime() + ttlMs) };
      return stored!.lease.fence;
    },
    async readLinaLedger() {
      return copy(stored!);
    },
    async runLinaLedgerTransaction(_campaign, _lease, fence, apply) {
      if (stored!.lease.fence !== fence) throw new LinaFenceError(fence, stored!.lease.fence);
      const before = copy(stored!);
      const { after, result } = apply(copy(before));
      linaLedgerChanges(before, after);
      // The partial unique index: one ACTIVE reservation per hypothesis and kind.
      const active = new Set<string>();
      for (const row of after.reservations.filter(({ status }) => status === "ACTIVE")) {
        const key = `${row.hypothesis}/${row.kind}`;
        if (active.has(key)) throw new Error(`unique index lina_reservations_one_active: ${key}`);
        active.add(key);
      }
      faults.hit("tx:database");
      stored = copy({ ...after, lease: stored!.lease });
      return result;
    },
  };
}

const LIMITS = { trials: 100, executions: 1000, runtime: 10_000 };

describe("mapping", () => {
  test("state to rows and back is the identity", () => {
    const snapshot: LinaLedgerSnapshot = {
      ledger: { campaign: "c-1", trialLimit: 10, executionLimit: 20, runtimeLimit: 30.5, overdrawn: true, mirrorLastSeq: 4, mirrorLastHash: "ab", mirrorRegistered: ["h-1"] },
      lease: { name: "lina:c-1", holder: "w1", fence: 3, heartbeatAt: new Date(1000), expiresAt: new Date(61_000) },
      attempts: [{ key: "att:h-1:1", campaign: "c-1", hypothesis: "h-1", n: 1, status: "COMMITTED", reason: null }],
      reservations: [
        // Rows come back ordered by key.
        { key: "rec:run:h-1:1", campaign: "c-1", hypothesis: "h-1", attempt: "run:h-1:1", kind: "EXECUTIONS", amount: 1, status: "SETTLED", settled: 1, reason: "recovered" },
        { key: "res:att:h-1:1:trial", campaign: "c-1", hypothesis: "h-1", attempt: "att:h-1:1", kind: "TRIALS", amount: 1, status: "SETTLED", settled: 1, reason: null },
      ],
    };
    const state = snapshotToState(snapshot);
    expect(state.limits).toEqual({ trials: 10, executions: 20, runtime: 30.5 });
    expect(state.reservations["rec:run:h-1:1"].kind).toBe("executions");
    expect(stateToSnapshot(state, snapshot.lease)).toEqual(snapshot);
  });
});

describe("repository change rules", () => {
  const base = (): LinaLedgerSnapshot => ({
    ledger: { campaign: "c-1", trialLimit: 10, executionLimit: 10, runtimeLimit: 10, overdrawn: false, mirrorLastSeq: 0, mirrorLastHash: "", mirrorRegistered: [] },
    lease: { name: "lina:c-1", holder: "w1", fence: 1, heartbeatAt: new Date(0), expiresAt: new Date(0) },
    attempts: [{ key: "att:h-1:1", campaign: "c-1", hypothesis: "h-1", n: 1, status: "RELEASED", reason: null }],
    reservations: [{ key: "res:att:h-1:1:trial", campaign: "c-1", hypothesis: "h-1", attempt: "att:h-1:1", kind: "TRIALS", amount: 1, status: "RELEASED", settled: null, reason: null }],
  });

  test("inserts new rows and updates only what changed", () => {
    const after = base();
    after.attempts.push({ key: "att:h-1:2", campaign: "c-1", hypothesis: "h-1", n: 2, status: "PENDING", reason: null });
    after.ledger.overdrawn = true;
    const changes = linaLedgerChanges(base(), after);
    expect(changes.attemptsToInsert.map(({ key }) => key)).toEqual(["att:h-1:2"]);
    expect(changes.attemptsToUpdate).toEqual([]);
    expect(changes.ledger).toMatchObject({ overdrawn: true });
  });

  test("refuses a deletion, a final state left, a changed amount, and a changed lease", () => {
    expect(() => linaLedgerChanges(base(), { ...base(), attempts: [] })).toThrow("cannot be deleted");
    const reopened = base();
    reopened.reservations[0].status = "ACTIVE";
    expect(() => linaLedgerChanges(base(), reopened)).toThrow("final");
    const amount = base();
    amount.reservations[0].amount = 2;
    expect(() => linaLedgerChanges(base(), amount)).toThrow("only its status");
    const lease = base();
    lease.lease.fence = 2;
    expect(() => linaLedgerChanges(base(), lease)).toThrow("lease");
  });
});

describe("the recorder over the database ledger", () => {
  async function drive(seed: number) {
    const random = seededRandom(seed);
    const p = 0.03 + 0.07 * random();
    let crashes = 0;
    const faults: Faults = {
      hit(point) {
        if (random() < p) {
          crashes++;
          throw new Crash(point);
        }
      },
      tear: () => {
        if (random() < p) {
          crashes++;
          return true;
        }
        return false;
      },
    };
    const repository = memoryRepository(faults);
    const ledger = new DatabaseLedger("c-futures-1", repository);
    await ledger.open(LIMITS);
    const journal = new Journal(new MemoryJournalStorage(), faults);
    const results = new MemoryResultStore();
    const ids = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i) => `h-${seed}-${i}`);
    let now = 0;
    for (let session = 0; session < 400; session++) {
      now += 61_000;
      const recorder = new LinaRecorder({ journal, ledger, results, faults }, `w${session}`);
      try {
        await recorder.start(now);
        for (const id of ids) await recorder.register(id, {});
        for (const id of recorder.pendingRuns()) await recorder.run(id, () => ({ content: id, minutes: 1 }));
        const lines = journal.lines();
        expect(checkInvariants(lines, await ledger.read())).toEqual([]);
        for (const id of ids) {
          expect(lines.filter(({ key }) => key === `reg:${id}`)).toHaveLength(1);
          expect(lines.filter(({ key }) => key.startsWith(`fin:${id}:`))).toHaveLength(1);
        }
        return crashes;
      } catch (error) {
        if (!(error instanceof Crash)) throw error;
      }
    }
    throw new Error("did not finish");
  }

  test("200 seeded random crash sequences register and measure exactly once", async () => {
    let crashes = 0;
    for (let seed = 1; seed <= 200; seed++) crashes += await drive(seed);
    expect(crashes).toBeGreaterThan(200);
  }, 120_000);

  test("a stale fence is refused as StaleFence", async () => {
    const repository = memoryRepository();
    const ledger = new DatabaseLedger("c-spot-1", repository);
    await ledger.open(LIMITS);
    const journal = new Journal(new MemoryJournalStorage());
    const results = new MemoryResultStore();
    const old = new LinaRecorder({ journal, ledger, results }, "a");
    await old.start(0);
    const fresh = new LinaRecorder({ journal, ledger, results }, "b");
    await fresh.start(61_000);
    await expect(old.register("h-1", {})).rejects.toThrow(StaleFence);
    expect(repository.rows().attempts).toEqual([]);
  });
});
