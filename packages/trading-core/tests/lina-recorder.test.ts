/**
 * What: Tests Lina's journal, ledger, lease and reconciler (phase C3).
 * Why: Revision 5 lists what C3 must prove: every row of the crash-state table; each crash point
 * repeated up to five times; at least 1,000 seeded random crash sequences; a stale writer
 * refused; no unique-key error; totals equal to the journal.
 */
import { describe, expect, test } from "vitest";
import {
  BudgetRefused,
  checkInvariants,
  Crash,
  Journal,
  JournalRefused,
  LinaBlocked,
  LinaRecorder,
  MemoryJournalStorage,
  MemoryLedger,
  MemoryResultStore,
  parseJournal,
  seededRandom,
  StaleFence,
  type BudgetKind,
  type Faults,
} from "../src/index.js";

/** Fires at chosen points: each point a number of times. */
class ScheduledFaults implements Faults {
  readonly fired: string[] = [];
  constructor(private readonly plan: Map<string, number> = new Map()) {}
  private fire(point: string) {
    const left = this.plan.get(point) ?? 0;
    if (left <= 0) return false;
    this.plan.set(point, left - 1);
    this.fired.push(point);
    return true;
  }
  hit(point: string) {
    if (this.fire(point)) throw new Crash(point);
  }
  tear(point: string) {
    return this.fire(point);
  }
}

/** Fires at random with a seeded probability. */
class RandomFaults implements Faults {
  crashes = 0;
  constructor(private readonly random: () => number, private readonly p: number) {}
  hit(point: string) {
    if (this.random() < this.p) {
      this.crashes++;
      throw new Crash(point);
    }
  }
  tear() {
    if (this.random() < this.p) {
      this.crashes++;
      return true;
    }
    return false;
  }
}

const LIMITS: Record<BudgetKind, number> = { trials: 100, executions: 1000, runtime: 10_000 };

function world(faults: Faults = new ScheduledFaults(), limits = LIMITS) {
  const storage = new MemoryJournalStorage();
  const journal = new Journal(storage, faults);
  const ledger = new MemoryLedger("c-futures-1", limits, faults);
  const results = new MemoryResultStore();
  const alerts: string[] = [];
  let session = 0;
  let now = 0;
  const worker = () => {
    session++;
    now += 61_000;
    return new LinaRecorder({ journal, ledger, results, faults, alert: (m) => alerts.push(m) }, `w${session}`);
  };
  return { storage, journal, ledger, results, alerts, worker, now: () => now };
}

type World = ReturnType<typeof world>;

const measure = (id: string) => () => ({ content: `events of ${id}`, minutes: 2 });

/** Sessions until every hypothesis is registered and measured; a Crash ends a session. */
async function drive(w: World, ids: readonly string[], maxSessions = 400) {
  for (let s = 0; s < maxSessions; s++) {
    const recorder = w.worker();
    try {
      await recorder.start(w.now());
      for (const id of ids) await recorder.register(id, { spec: id });
      for (const id of recorder.pendingRuns()) await recorder.run(id, measure(id));
      return s + 1;
    } catch (error) {
      if (!(error instanceof Crash)) throw error;
    }
  }
  throw new Error("did not finish");
}

function exactlyOnce(w: World, ids: readonly string[]) {
  const lines = w.journal.lines();
  expect(checkInvariants(lines, w.ledger.state)).toEqual([]);
  for (const id of ids) {
    expect(lines.filter(({ key }) => key === `reg:${id}`)).toHaveLength(1);
    expect(lines.filter(({ key }) => key.startsWith(`fin:${id}:`))).toHaveLength(1);
  }
  const trials = Object.values(w.ledger.state.reservations).filter((r) => r.kind === "trials" && r.status === "SETTLED");
  expect(trials.reduce((sum, r) => sum + (r.settled ?? 0), 0)).toBe(ids.length);
}

describe("normal path", () => {
  test("registers once, runs once, and keeps the invariants", async () => {
    const w = world();
    const recorder = w.worker();
    expect(await recorder.start(w.now())).toBe(1);
    expect(await recorder.register("h-1", { spec: "a" })).toBe("REGISTERED");
    expect(await recorder.register("h-1", { spec: "a" })).toBe("ALREADY");
    expect(await recorder.run("h-1", measure("h-1"))).toBe("FINISHED");
    expect(await recorder.run("h-1", measure("h-1"))).toBe("ALREADY");
    expect(w.journal.lines().map(({ key }) => key)).toEqual(["fence:1", "reg:h-1", "run:h-1:1", "fin:h-1:1"]);
    exactlyOnce(w, ["h-1"]);
    expect(recorder.pendingRuns()).toEqual([]);
  });

  test("every line carries the writer's fence and the chain", async () => {
    const w = world();
    const recorder = w.worker();
    await recorder.start(w.now());
    await recorder.register("h-1", {});
    const [fence, reg] = w.journal.lines();
    expect(reg.prev).toBe(fence.hash);
    expect(reg.fence).toBe(1);
    expect(reg.data.attempt).toBe("att:h-1:1");
  });
});

describe("crash-state table", () => {
  const start = async (w: World) => {
    const recorder = w.worker();
    await recorder.start(w.now());
    return recorder;
  };
  const crashOnce = async (point: string, action: (w: World) => Promise<void>) => {
    const w = world(new ScheduledFaults(new Map([[point, 1]])));
    await expect(action(w)).rejects.toThrow(Crash);
    return w;
  };
  const registerAndRun = async (w: World) => {
    const recorder = await start(w);
    await recorder.register("h-1", {});
    await recorder.run("h-1", measure("h-1"));
  };

  test("row 1: crash before step 2 leaves nothing; the hypothesis stays READY", async () => {
    const w = await crashOnce("tx:reserve-trial", registerAndRun);
    expect(w.ledger.state.attempts).toEqual({});
    const recorder = await start(w);
    expect(await recorder.register("h-1", {})).toBe("REGISTERED");
    expect(w.journal.lines().find(({ key }) => key === "reg:h-1")!.data.attempt).toBe("att:h-1:1");
  });

  test("row 2 cannot happen: steps 2 and 3 are one transaction", async () => {
    const w = await crashOnce("tx:reserve-trial", registerAndRun);
    expect(Object.keys(w.ledger.state.attempts)).toHaveLength(0);
    expect(Object.keys(w.ledger.state.reservations)).toHaveLength(0);
  });

  test("rows 3 and 6: crash after the reservation releases it, writes rel, and the next attempt is n + 1", async () => {
    const w = await crashOnce("after-reserve-trial", registerAndRun);
    expect(w.ledger.state.reservations["res:att:h-1:1:trial"].status).toBe("ACTIVE");
    const recorder = w.worker();
    await recorder.start(w.now());
    expect(w.ledger.state.attempts["att:h-1:1"].status).toBe("RELEASED");
    expect(w.ledger.state.reservations["res:att:h-1:1:trial"].status).toBe("RELEASED");
    expect(w.journal.lines().some(({ key }) => key === "rel:att:h-1:1")).toBe(true);
    await recorder.register("h-1", {});
    expect(w.journal.lines().find(({ key }) => key === "reg:h-1")!.data.attempt).toBe("att:h-1:2");
    await recorder.run("h-1", measure("h-1"));
    exactlyOnce(w, ["h-1"]);
  });

  test("row 4: a torn reg line is quarantined with its hash, then row 3", async () => {
    const w = await crashOnce("write:REG", registerAndRun);
    expect(parseJournal(w.storage.text).tail).not.toBe("");
    const recorder = await start(w);
    expect(w.storage.quarantined).toHaveLength(1);
    expect(w.alerts.join()).toContain("quarantined");
    expect(w.ledger.state.attempts["att:h-1:1"].status).toBe("RELEASED");
    await recorder.register("h-1", {});
    await recorder.run("h-1", measure("h-1"));
    exactlyOnce(w, ["h-1"]);
  });

  test("row 5: crash after the reg line commits the attempt; registering again does nothing", async () => {
    for (const point of ["after-reg", "tx:commit-trial"]) {
      const w = await crashOnce(point, registerAndRun);
      const recorder = w.worker();
      await recorder.start(w.now());
      expect(w.ledger.state.attempts["att:h-1:1"].status).toBe("COMMITTED");
      expect(await recorder.register("h-1", {})).toBe("ALREADY");
      await recorder.run("h-1", measure("h-1"));
      exactlyOnce(w, ["h-1"]);
    }
  });

  test("row 6: a release whose rel line was torn gets its rel line", async () => {
    const w = world(new ScheduledFaults(new Map([["after-reserve-trial", 1], ["write:REL", 1]])));
    await expect(registerAndRun(w)).rejects.toThrow(Crash);
    await expect(start(w)).rejects.toThrow(Crash);
    expect(w.ledger.state.attempts["att:h-1:1"].status).toBe("RELEASED");
    await start(w);
    expect(w.journal.lines().filter(({ key }) => key === "rel:att:h-1:1")).toHaveLength(1);
  });

  test("row 7: registered but never run is listed and runs normally", async () => {
    const w = await crashOnce("tx:reserve-run", registerAndRun);
    const recorder = await start(w);
    expect(recorder.pendingRuns()).toEqual(["h-1"]);
    await recorder.run("h-1", measure("h-1"));
    exactlyOnce(w, ["h-1"]);
  });

  test("row 8: a database restored from an older backup gets a recovery charge, past the limit", async () => {
    const w = world(new ScheduledFaults(), { ...LIMITS, trials: 1 });
    const backup = structuredClone(w.ledger.state);
    await registerAndRun(w);
    w.ledger.state = { ...backup, lease: w.ledger.state.lease };
    await start(w);
    const state = w.ledger.state;
    expect(state.reservations["rec:h-1:trial"]).toMatchObject({ status: "SETTLED", settled: 1 });
    expect(state.reservations["rec:run:h-1:1"]).toMatchObject({ status: "SETTLED", settled: 1 });
    expect(state.overdrawn).toBe(true);
    expect(w.alerts.join()).toContain("OVERDRAWN");
    expect(checkInvariants(w.journal.lines(), state)).toEqual([]);
    await expect(w.worker().register("h-2", {})).rejects.toThrow();
  });

  test("row 9: a reg line naming a released attempt stops Lina", async () => {
    const w = world();
    await registerAndRun(w);
    w.ledger.state.attempts["att:h-1:1"].status = "RELEASED";
    await expect(start(w)).rejects.toThrow(LinaBlocked);
    expect(w.alerts.join()).toContain("row 9");
  });

  test("row 10: a run reservation without RUN_STARTED is released", async () => {
    const w = await crashOnce("after-reserve-run", registerAndRun);
    const recorder = await start(w);
    expect(w.ledger.state.reservations["res:run:h-1:1"].status).toBe("RELEASED");
    await recorder.run("h-1", measure("h-1"));
    expect(w.journal.lines().some(({ key }) => key === "fin:h-1:2")).toBe(true);
    exactlyOnce(w, ["h-1"]);
  });

  test("row 11: a run that crashed before its result is interrupted, charged, and run again", async () => {
    const w = await crashOnce("after-run-started", registerAndRun);
    const recorder = await start(w);
    expect(w.journal.lines().some(({ key }) => key === "int:h-1:1")).toBe(true);
    expect(w.ledger.state.reservations["res:run:h-1:1"]).toMatchObject({ status: "SETTLED", settled: 1 });
    expect(recorder.pendingRuns()).toEqual(["h-1"]);
    await recorder.run("h-1", measure("h-1"));
    exactlyOnce(w, ["h-1"]);
  });

  test("row 12: a verified result file without RUN_FINISHED is finished as recovered, once", async () => {
    const w = await crashOnce("after-result", registerAndRun);
    const recorder = await start(w);
    expect(w.journal.lines().find(({ key }) => key === "fin:h-1:1")!.data.recovered).toBe(true);
    expect(await recorder.run("h-1", measure("h-1"))).toBe("ALREADY");
    exactlyOnce(w, ["h-1"]);
  });

  test("row 13: RUN_FINISHED without settling is settled once", async () => {
    for (const point of ["after-run-finished", "tx:settle-run"]) {
      const w = await crashOnce(point, registerAndRun);
      await start(w);
      expect(w.ledger.state.reservations["res:run:h-1:1:runtime"]).toMatchObject({ status: "SETTLED", settled: 2 });
      exactlyOnce(w, ["h-1"]);
    }
  });

  test("row 14: a broken chain or a mirror ahead of the journal stops Lina", async () => {
    const broken = world();
    await registerAndRun(broken);
    broken.storage.text = broken.storage.text.replace('"spec"', '"spek"').replace("h-1", "h-9");
    await expect(start(broken)).rejects.toThrow(LinaBlocked);
    const ahead = world();
    await registerAndRun(ahead);
    ahead.ledger.state.mirror.lastSeq = 99;
    await expect(start(ahead)).rejects.toThrow(LinaBlocked);
  });

  test("row 15: a stale writer is refused by the journal and by the database", async () => {
    const w = world();
    const old = w.worker();
    await old.start(w.now());
    const fresh = w.worker();
    await fresh.start(w.now());
    await expect(old.register("h-1", {})).rejects.toThrow(StaleFence);
    expect(() => w.journal.append({ key: "reg:h-x", type: "REG", data: {} }, old.currentFence)).toThrow(JournalRefused);
    expect(w.journal.lines().map(({ key }) => key)).toEqual(["fence:1", "fence:2"]);
  });

  test("a live lease cannot be taken by another worker", async () => {
    const w = world();
    const first = w.worker();
    await first.start(w.now());
    const second = new LinaRecorder({ journal: w.journal, ledger: w.ledger, results: w.results }, "other");
    await expect(second.start(w.now() + 1_000)).rejects.toThrow("another worker holds the lease");
  });
});

describe("budget", () => {
  test("a trial is refused when none is left, and never refunded", async () => {
    const w = world(new ScheduledFaults(), { ...LIMITS, trials: 2 });
    const recorder = w.worker();
    await recorder.start(w.now());
    await recorder.register("h-1", {});
    await recorder.register("h-2", {});
    await expect(recorder.register("h-3", {})).rejects.toThrow(BudgetRefused);
    expect(w.journal.lines().filter(({ type }) => type === "REG")).toHaveLength(2);
  });

  test("a registered trial with no execution left becomes FAILED_BUDGET and the campaign OVERDRAWN", async () => {
    const w = world(new ScheduledFaults(), { ...LIMITS, executions: 1 });
    const recorder = w.worker();
    await recorder.start(w.now());
    await recorder.register("h-1", {});
    await recorder.register("h-2", {});
    expect(await recorder.run("h-1", measure("h-1"))).toBe("FINISHED");
    expect(await recorder.run("h-2", measure("h-2"))).toBe("FAILED_BUDGET");
    expect(w.ledger.state.overdrawn).toBe(true);
    expect(recorder.pendingRuns()).toEqual([]);
    expect(checkInvariants(w.journal.lines(), w.ledger.state)).toEqual([]);
  });

  test("a runtime overrun is charged past the limit and overdraws the campaign", async () => {
    const w = world(new ScheduledFaults(), { ...LIMITS, runtime: 3 });
    const recorder = w.worker();
    await recorder.start(w.now());
    await recorder.register("h-1", {});
    await recorder.run("h-1", () => ({ content: "x", minutes: 9 }), 1);
    expect(w.ledger.state.reservations["res:run:h-1:1:runtime"].settled).toBe(9);
    expect(w.ledger.state.overdrawn).toBe(true);
  });

  test("a measurement error is FAILED_ERROR, final, and charged", async () => {
    const w = world();
    const recorder = w.worker();
    await recorder.start(w.now());
    await recorder.register("h-1", {});
    expect(await recorder.run("h-1", () => { throw new Error("bad data"); })).toBe("FAILED_ERROR");
    expect(await recorder.run("h-1", measure("h-1"))).toBe("ALREADY");
    expect(checkInvariants(w.journal.lines(), w.ledger.state)).toEqual([]);
  });
});

describe("crash points", () => {
  const POINTS = [
    "tx:reserve-trial", "after-reserve-trial", "write:REG", "after-reg", "tx:commit-trial",
    "tx:reserve-run", "after-reserve-run", "write:RUN_STARTED", "after-run-started", "after-result",
    "write:RUN_FINISHED", "after-run-finished", "tx:settle-run", "write:FENCE", "write:REL",
    "write:RUN_INTERRUPTED", "tx:row-3", "tx:row-5", "tx:row-10", "tx:row-13", "tx:mirror",
  ];

  /** Reconciler points only run after an earlier crash: this one, once. */
  const TRIGGER: Record<string, string> = {
    "write:REL": "after-reserve-trial",
    "tx:row-3": "after-reserve-trial",
    "tx:row-5": "after-reg",
    "tx:row-10": "after-reserve-run",
    "tx:row-13": "after-run-finished",
    "write:RUN_INTERRUPTED": "after-run-started",
    "tx:mirror": "after-reg",
  };

  test.each(POINTS)("%s, repeated one to five times, still registers and measures exactly once", async (point) => {
    for (let times = 1; times <= 5; times++) {
      const plan = new Map([[point, times]]);
      if (TRIGGER[point]) plan.set(TRIGGER[point], 1);
      const faults = new ScheduledFaults(plan);
      const w = world(faults);
      await drive(w, ["h-1", "h-2"]);
      exactlyOnce(w, ["h-1", "h-2"]);
      // A point past the commit is reached once per hypothesis: the reconciler finishes the rest.
      expect(faults.fired.filter((fired) => fired === point).length).toBeGreaterThanOrEqual(Math.min(times, 2));
    }
  });

  test("1,000 seeded random crash sequences: exactly once, no unique-key error, totals equal the journal", async () => {
    let crashes = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const random = seededRandom(seed);
      const faults = new RandomFaults(random, 0.03 + 0.07 * random());
      const w = world(faults);
      const ids = Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => `h-${seed}-${i}`);
      await drive(w, ids);
      exactlyOnce(w, ids);
      crashes += faults.crashes;
    }
    expect(crashes).toBeGreaterThan(1000);
  }, 120_000);
});
